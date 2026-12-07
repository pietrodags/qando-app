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
  const problems = exports
    .filter((name) => !names(section, name))
    .map((name) => `✗ ${folder}: export "${name}" (${file}) is not in the guide`);
  for (const { name, members } of classes) {
    if (members.length === 0) continue;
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
 * What a file offers the rest of the code, read from its syntax (comments and strings never
 * count): the names it exports of its own, however written, and its exported classes with their
 * inputs, outputs and models, each under the name it is exported with. Default exports and what
 * it exports from another module are left out.
 */
function publicPieces(
  file: string,
  source: string,
): { exports: string[]; classes: { name: string; members: SignalMember[] }[] } {
  const statements = ts.createSourceFile(file, source, ts.ScriptTarget.Latest).statements;
  const own = new Set(statements.flatMap(declaredNames));
  const classes = new Map<string, ts.ClassDeclaration>();
  const exported = new Map<string, string>();
  for (const statement of statements) {
    if (ts.isClassDeclaration(statement) && statement.name !== undefined) {
      classes.set(statement.name.text, statement);
    }
    if (isNamedExport(statement)) {
      for (const name of declaredNames(statement)) exported.set(name, name);
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier === undefined &&
      statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const { name, propertyName } of statement.exportClause.elements) {
        const local = (propertyName ?? name).text;
        if (name.text !== 'default' && own.has(local)) exported.set(name.text, local);
      }
    }
  }
  return {
    exports: [...exported.keys()],
    classes: [...exported].flatMap(([name, local]) => {
      const declaration = classes.get(local);
      return declaration === undefined ? [] : [{ name, members: signalMembers(declaration) }];
    }),
  };
}

function declaredNames(statement: ts.Statement): string[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name }) => boundNames(name));
  }
  if (ts.isImportEqualsDeclaration(statement)) {
    return ts.isExternalModuleReference(statement.moduleReference) ? [] : [statement.name.text];
  }
  if (
    (ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement) ||
      ts.isModuleDeclaration(statement)) &&
    statement.name !== undefined &&
    ts.isIdentifier(statement.name)
  ) {
    return [statement.name.text];
  }
  return [];
}

function boundNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? boundNames(element.name) : [],
  );
}

function isNamedExport(statement: ts.Statement): boolean {
  const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
  const kinds = modifiers.map((modifier) => modifier.kind);
  return (
    kinds.includes(ts.SyntaxKind.ExportKeyword) && !kinds.includes(ts.SyntaxKind.DefaultKeyword)
  );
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

function names(text: string, name: string): boolean {
  const word = '[\\p{ID_Continue}$]';
  return new RegExp(`(?<!${word})${RegExp.escape(name)}(?!${word})`, 'u').test(text);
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
