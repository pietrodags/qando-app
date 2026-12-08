import { compile, parse, postprocess, preprocess } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { type DefaultTreeAdapterTypes, defaultTreeAdapter, parseFragment } from 'parse5';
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

/**
 * The elements that separate the words beside them within a line of GitHub's page: a code span's
 * box, an image and a footnote's number. micromark writes a line ending between blocks and cells and
 * after a line break, which separates them too; bold, italics and links join them.
 */
const APART = new Set(['code', 'img', 'sup']);

const SIGNAL_FUNCTIONS = new Set(['input', 'output', 'model']);

/**
 * The problems, one line each: every place where GitHub may show the guide otherwise than this
 * check reads it, at the line where it starts (`✗ guide, line <n>: …`), then every place where the
 * guide and the code disagree (`✗ <folder>: …`); empty when the guide is up to date. It checks that every folder has its section and every
 * public piece is named there, not that what the guide says of them is true.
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
  const { sections, misread } = readGuide(guide);
  const files = paths.filter((path) => !isGenerated(path));
  const folders = foldersOf(files);
  const problems = [...misread];

  for (const folder of folders) {
    const section = sections.get(folder);
    if (section === undefined) {
      problems.push(`✗ ${folder}: the folder has no section in the guide`);
      continue;
    }
    if (section.headings > 1) {
      problems.push(`✗ ${folder}: the folder has more than one section in the guide`);
    }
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

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
type Event = ReturnType<typeof postprocess>[number];

/** A folder's sections, read together in the order of the page. */
interface Section {
  headings: number;
  text: string;
  /** Each table row with a component's name in bold code (`**`VotePage`**`), in order. */
  readonly rows: { readonly name: string; readonly text: string }[];
}

/**
 * The sections of the page GitHub shows: the guide rendered with GitHub's extensions, then read as
 * a browser reads the page.
 */
function readGuide(guide: string): { sections: Map<string, Section>; misread: string[] } {
  const options = { extensions: [gfm()], htmlExtensions: [gfmHtml()] };
  const events = postprocess(
    parse(options)
      .document()
      .write(preprocess()(guide, undefined, true)),
  );
  const sections = new Map<string, Section>();
  let inFolders = false;
  let current = emptySection();
  const visit = (node: Node): void => {
    if (defaultTreeAdapter.isTextNode(node)) {
      current.text += node.value;
      return;
    }
    if (!defaultTreeAdapter.isElementNode(node)) return;
    if (node.tagName === 'h2') {
      inFolders = textIn(node) === 'Folders';
      current = emptySection();
      return;
    }
    if (node.tagName === 'h3') {
      const folder = inFolders ? onlyCode(node) : undefined;
      current = emptySection();
      if (folder !== undefined) {
        current = sections.get(folder) ?? current;
        sections.set(folder, current);
      }
      current.headings += 1;
      return;
    }
    const name = node.tagName === 'strong' ? onlyCode(node) : undefined;
    const row = rowOf(node);
    if (name !== undefined && row !== undefined) current.rows.push({ name, text: textIn(row) });
    const apart = APART.has(node.tagName) ? '\n' : '';
    current.text += apart;
    node.childNodes.forEach(visit);
    current.text += apart;
  };
  parseFragment(compile(options)(events)).childNodes.forEach(visit);
  return { sections, misread: misreadLines(guide, events) };
}

/**
 * The lines GitHub may show otherwise than this check reads them: HTML, which the check reads as
 * text and GitHub by rules of its own (an older CommonMark, its sanitizer) that no library
 * reproduces; a `<` that GitHub alone may take for the start of HTML (`<source`); and `\\|` outside
 * a code block, which GitHub's tables take for an escaped `|`.
 */
function misreadLines(guide: string, events: readonly Event[]): string[] {
  // Each token is in two events, its start and its end; the lines are kept once.
  const tokens = events.map(([, token]) => token);
  const code = tokens.filter(({ type }) => type === 'codeFenced' || type === 'codeIndented');
  const problems = tokens
    .filter(({ type }) => type === 'htmlFlow' || type === 'htmlText')
    .map(({ start }) => ({
      line: start.line,
      text: 'HTML, which GitHub shows by rules of its own: write it in Markdown',
    }));
  for (const [, token, context] of events) {
    if (token.type === 'data' && /<[a-z/!?]/i.test(context.sliceSerialize(token))) {
      problems.push({
        line: token.start.line,
        text: '"<", which GitHub may take for the start of HTML: write it "\\<"',
      });
    }
  }
  guide.split('\n').forEach((text, index) => {
    const line = index + 1;
    if (
      text.includes('\\\\|') &&
      !code.some(({ start, end }) => start.line <= line && line <= end.line)
    ) {
      problems.push({
        line,
        text: '"\\\\|", which a table on GitHub reads as an escaped "|": write it another way',
      });
    }
  });
  const lines = problems
    .toSorted((a, b) => a.line - b.line)
    .map(({ line, text }) => `✗ guide, line ${line}: ${text}`);
  return [...new Set(lines)];
}

function emptySection(): Section {
  return { headings: 0, text: '', rows: [] };
}

function shownText(node: Node): string {
  if (defaultTreeAdapter.isTextNode(node)) return node.value;
  if (!defaultTreeAdapter.isElementNode(node)) return '';
  const text = textIn(node);
  return APART.has(node.tagName) ? `\n${text}\n` : text;
}

function textIn(element: Element): string {
  return element.childNodes.map(shownText).join('');
}

function onlyCode(element: Element): string | undefined {
  const [code, ...rest] = element.childNodes;
  return code !== undefined &&
    rest.length === 0 &&
    defaultTreeAdapter.isElementNode(code) &&
    code.tagName === 'code'
    ? textIn(code)
    : undefined;
}

function rowOf(element: Element): Element | undefined {
  const parent = element.parentNode;
  if (parent === null || !defaultTreeAdapter.isElementNode(parent)) return undefined;
  return parent.tagName === 'tr' ? parent : rowOf(parent);
}

function sourceProblems(folder: string, file: string, source: string, section: Section): string[] {
  const { exports, classes } = publicPieces(file, source);
  const problems = exports.flatMap((name) => {
    if (!isIdentifier(name)) {
      return [
        `✗ ${folder}: export ${JSON.stringify(name)} (${file}) is not an identifier, so the guide cannot name it`,
      ];
    }
    return names(section.text, name)
      ? []
      : [`✗ ${folder}: export "${name}" (${file}) is not in the guide`];
  });
  for (const { name, members } of classes) {
    if (members.length === 0 || !isIdentifier(name)) continue;
    const row = section.rows.find((candidate) => candidate.name === name)?.text;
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
