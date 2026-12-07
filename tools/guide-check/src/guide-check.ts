import ts from 'typescript';

/** Folders with no section: generated, local-only or tool data, wherever they are. */
const GENERATED_NAMES = new Set([
  '.git',
  'node_modules',
  'dist',
  'reports',
  'test-results',
  '.features-gen',
  '.angular',
]);

/** Generated folders that are committed, by path. */
const GENERATED_PATHS = new Set(['apps/api/drizzle/meta']);

const SECTION_HEADING = /^### `([^`]+)`\s*$/;

const SIGNAL_FUNCTIONS = new Set(['input', 'output', 'model']);

/**
 * Every place where the guide and the code disagree, one line each (`✗ <folder>: …`); empty when
 * the guide is up to date. It checks that every folder has its section and every public piece is
 * named there, not that what the guide says of them is true.
 *
 * @param paths every file of the repository, relative to its root with `/` separators.
 * @param read the contents of one of `paths`; only the TypeScript sources the guide must describe
 *   are read.
 */
export function guideProblems(
  guide: string,
  paths: readonly string[],
  read: (path: string) => string,
): string[] {
  const sections = folderSections(guide);
  const files = paths.filter((path) => !isGenerated(path));
  const folders = foldersOf(files);
  const problems: string[] = [];

  for (const folder of folders) {
    const texts = sections.get(folder);
    if (texts === undefined) {
      problems.push(`✗ ${folder}: the folder has no section in the guide`);
      continue;
    }
    if (texts.length > 1) {
      problems.push(`✗ ${folder}: the folder has more than one section in the guide`);
    }
    const section = texts.join('\n');
    for (const path of files.filter((file) => folderOf(file) === folder && isDescribed(file))) {
      problems.push(...sourceProblems(folder, fileName(path), read(path), section));
    }
  }
  for (const folder of sections.keys()) {
    if (!folders.includes(folder)) {
      problems.push(`✗ ${folder}: the section names a folder that no longer exists`);
    }
  }
  return problems;
}

function folderSections(guide: string): Map<string, string[]> {
  const found: { folder: string; lines: string[] }[] = [];
  let inFolders = false;
  let current: string[] | undefined;
  for (const line of guide.split('\n')) {
    if (line.startsWith('## ')) {
      inFolders = line.trim() === '## Folders';
      current = undefined;
    } else if (line.startsWith('### ')) {
      const folder = inFolders ? SECTION_HEADING.exec(line)?.[1] : undefined;
      current = undefined;
      if (folder !== undefined) {
        current = [];
        found.push({ folder, lines: current });
      }
    } else {
      current?.push(line);
    }
  }
  const sections = new Map<string, string[]>();
  for (const { folder, lines } of found) {
    sections.set(folder, [...(sections.get(folder) ?? []), lines.join('\n')]);
  }
  return sections;
}

function sourceProblems(folder: string, file: string, source: string, section: string): string[] {
  const { exports, classes } = publicPieces(file, source);
  const problems = exports.flatMap((name) => {
    if (!isIdentifier(name)) {
      return [
        `✗ ${folder}: export ${JSON.stringify(name)} (${file}) is not an identifier, so the guide cannot name it`,
      ];
    }
    return names(section, name)
      ? []
      : [`✗ ${folder}: export "${name}" (${file}) is not in the guide`];
  });
  for (const { name, members } of classes) {
    if (members.length === 0 || !isIdentifier(name)) continue;
    const row = section.split('\n').find((line) => line.includes(`**\`${name}\`**`));
    if (row === undefined) {
      problems.push(`✗ ${folder}: component "${name}" (${file}) has no row in the guide`);
      continue;
    }
    for (const member of members.filter((member) => !names(row, member.name))) {
      problems.push(
        `✗ ${folder}: ${member.kind} "${member.name}" of ${name} (${file}) is not in its row`,
      );
    }
  }
  return problems;
}

interface SignalMember {
  readonly name: string;
  readonly kind: string;
}

/**
 * What a file offers the rest of the code, as TypeScript reads its exports: the names it exports
 * of its own, and its exported classes with their inputs, outputs and models, each under the name
 * it is exported with; a class exported only as a type has none. Default exports, an assigned
 * export (`export =`) and what it exports from another module are left out.
 */
function publicPieces(
  file: string,
  source: string,
): { exports: string[]; classes: { name: string; members: SignalMember[] }[] } {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const checker = ts.createProgram([file], {}, singleFileHost(sourceFile)).getTypeChecker();
  const symbols = [...(checker.getSymbolAtLocation(sourceFile)?.exports?.values() ?? [])];
  const exports: string[] = [];
  const classes: { name: string; members: SignalMember[] }[] = [];
  for (const symbol of symbols.toSorted((a, b) => firstPosition(a) - firstPosition(b))) {
    if (isUnnamed(symbol)) continue;
    const declarations = ownDeclarations(checker, symbol);
    if (declarations.length === 0) continue;
    exports.push(symbol.name);
    const declaration = declarations.find(ts.isClassDeclaration);
    const typeOnly = (symbol.declarations ?? []).some(ts.isTypeOnlyImportOrExportDeclaration);
    if (declaration !== undefined && !typeOnly) {
      classes.push({ name: symbol.name, members: signalMembers(declaration) });
    }
  }
  return { exports, classes };
}

/**
 * A default export, `export * from` or `export =`, which the module's own table holds beside its
 * names; a name exported as 'export=' shares the key of `export =`, not its declaration.
 */
function isUnnamed(symbol: ts.Symbol): boolean {
  const key = symbol.escapedName;
  return (
    key === ts.InternalSymbolName.Default ||
    key === ts.InternalSymbolName.ExportStar ||
    (symbol.declarations ?? []).some(ts.isExportAssignment)
  );
}

/**
 * The declarations of the file an export stands for: an alias's target, and any declaration of the
 * file under the same name (an interface beside a re-exported value). The program holds this file
 * alone: a name from another module resolves to no declaration.
 */
function ownDeclarations(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Declaration[] {
  const declarations = symbol.declarations ?? [];
  if (!(symbol.flags & ts.SymbolFlags.Alias)) return declarations;
  const local = declarations.filter(
    (declaration) =>
      !ts.isExportSpecifier(declaration) &&
      !ts.isImportEqualsDeclaration(declaration) &&
      !ts.isNamespaceExport(declaration),
  );
  return [...local, ...(checker.getAliasedSymbol(symbol).declarations ?? [])];
}

function singleFileHost(sourceFile: ts.SourceFile): ts.CompilerHost {
  return {
    getSourceFile: (name) => (name === sourceFile.fileName ? sourceFile : undefined),
    getCanonicalFileName: (name) => name,
    // Stryker disable all: no answer below changes the exports the checker reads; they keep the
    // program off the disk.
    fileExists: () => false,
    readFile: () => undefined,
    writeFile: () => undefined,
    getDefaultLibFileName: () => 'lib.d.ts',
    getCurrentDirectory: () => '',
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    // Stryker restore all
  };
}

function firstPosition(symbol: ts.Symbol): number {
  return Math.min(...(symbol.declarations ?? []).map((declaration) => declaration.pos));
}

function signalMembers(declaration: ts.ClassDeclaration): SignalMember[] {
  return declaration.members.flatMap((member) => {
    if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name)) return [];
    const initializer = member.initializer;
    if (initializer === undefined || !ts.isCallExpression(initializer)) return [];
    const callee = initializer.expression;
    const signal =
      ts.isPropertyAccessExpression(callee) && callee.name.text === 'required'
        ? callee.expression
        : callee;
    if (!ts.isIdentifier(signal) || !SIGNAL_FUNCTIONS.has(signal.text)) return [];
    return [{ name: member.name.text, kind: signal.text }];
  });
}

function isIdentifier(name: string): boolean {
  return /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name);
}

function names(text: string, name: string): boolean {
  const escaped = name.replaceAll('$', '\\$');
  return new RegExp(`(?<![\\p{ID_Continue}$])${escaped}(?![\\p{ID_Continue}$])`, 'u').test(text);
}

function isGenerated(path: string): boolean {
  const parts = path.split('/');
  return parts.some(
    (part, index) =>
      GENERATED_NAMES.has(part) || GENERATED_PATHS.has(parts.slice(0, index + 1).join('/')),
  );
}

function isDescribed(path: string): boolean {
  return path.endsWith('.ts') && !/\.(test|spec|d)\.ts$/.test(path);
}

function foldersOf(files: readonly string[]): string[] {
  const folders = new Set<string>(['.']);
  for (const file of files) {
    const parts = file.split('/').slice(0, -1);
    parts.forEach((_, index) => folders.add(parts.slice(0, index + 1).join('/')));
  }
  // `.` sorts before every other path, `.github` included.
  return [...folders].sort();
}

function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash === -1 ? '.' : path.slice(0, slash);
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}
