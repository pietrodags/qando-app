import type { Html, Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmFootnote } from 'micromark-extension-gfm-footnote';
import { gfmTable } from 'micromark-extension-gfm-table';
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

const SECTION_TITLE = /^`([^`]+)`$/;

const SIGNAL_FUNCTIONS = new Set(['input', 'output', 'model']);

/**
 * Every place where the guide and the code disagree, one line each (`✗ <folder>: …`), after every
 * HTML comment the guide leaves open (`✗ guide, line <n>: …`); empty when the guide is up to date.
 * It checks that every folder has its section and every public piece is named there, not that what
 * the guide says of them is true.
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
  const { sections, openComments } = readGuide(guide);
  const files = paths.filter((path) => !isGenerated(path));
  const folders = foldersOf(files);
  const problems = openComments.map(
    (line) =>
      `✗ guide, line ${line}: an HTML comment is not closed in its block of HTML, so GitHub hides what follows it`,
  );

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

/**
 * `openComments` are the lines of the raw HTML that leaves a comment open: Markdown ends that HTML
 * there, but the browser's comment runs on, over whatever Markdown follows, which is still read.
 */
function readGuide(text: string): { sections: Map<string, string[]>; openComments: number[] } {
  // micromark skips a leading byte order mark without counting it in the offsets it gives.
  const guide = text.replace(/^\uFEFF/, '');
  // Of GitHub's extensions, only tables and footnotes change what is read here (a cell or a note is
  // read apart); its autolink literals would be made after the parse, with no place in the source
  // for `place` to read.
  const tree = fromMarkdown(guide, {
    extensions: [gfmTable(), gfmFootnote()],
    mdastExtensions: [gfmTableFromMarkdown(), gfmFootnoteFromMarkdown()],
  });
  const found: { folder: string; blocks: string[] }[] = [];
  let inFolders = false;
  let current: string[] | undefined;
  for (const node of tree.children) {
    if (node.type === 'heading' && (node.depth === 2 || node.depth === 3)) {
      const title = node.children
        .map((child) => shownSource(guide, child))
        .join('')
        .trim();
      current = undefined;
      if (node.depth === 2) {
        inFolders = title === 'Folders';
        continue;
      }
      const folder = inFolders ? SECTION_TITLE.exec(title)?.[1] : undefined;
      if (folder !== undefined) {
        current = [];
        found.push({ folder, blocks: current });
      }
    } else {
      current?.push(shownSource(guide, node));
    }
  }
  const sections = new Map<string, string[]>();
  for (const { folder, blocks } of found) {
    sections.set(folder, [...(sections.get(folder) ?? []), blocks.join('\n')]);
  }
  const openComments = htmlNodes(tree)
    .filter((node) => node.value.lastIndexOf('<!--') > node.value.lastIndexOf('-->'))
    .map((node) => place(node).line);
  return { sections, openComments };
}

function htmlNodes(node: Nodes): Html[] {
  if (node.type === 'html') return [node];
  const children: readonly Nodes[] = 'children' in node ? node.children : [];
  return children.flatMap(htmlNodes);
}

function shownSource(guide: string, node: Nodes): string {
  // A space, not nothing: a tag may break the words on either side (`<br>`).
  if (node.type === 'html') return ' ';
  const { start, end } = place(node);
  let text = '';
  let from = start;
  for (const child of 'children' in node ? node.children : []) {
    text += guide.slice(from, place(child).start) + shownSource(guide, child);
    from = place(child).end;
  }
  return text + guide.slice(from, end);
}

function place(node: Nodes): { start: number; end: number; line: number } {
  const { start, end } = node.position as {
    start: { offset: number; line: number };
    end: { offset: number };
  };
  return { start: start.offset, end: end.offset, line: start.line };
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
 * The declarations of the file an export stands for: an alias's target, and the declarations the
 * file exports under the same name (an interface beside a re-exported value). The program holds
 * this file alone: a name from another module resolves to no declaration.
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
    fileExists: (name) => name === sourceFile.fileName,
    getCurrentDirectory: () => '',
    // Stryker disable all: no answer below changes the exports the checker reads; they keep the
    // program off the disk.
    readFile: () => undefined,
    writeFile: () => undefined,
    getDefaultLibFileName: () => 'lib.d.ts',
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
