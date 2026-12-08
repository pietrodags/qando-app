import { extname, posix } from 'node:path';

import { util } from 'prettier';
import ts from 'typescript';

/** The formatter's width, which it keeps for code but never for comments. */
const MAX_WIDTH = 100;

const OTHER = "(another program's name goes without backticks)";
const notInCode = (span: string) => `\`${span}\` is not in the code; name it as it is now ${OTHER}`;
const partNotInCode = (span: string, part: string) =>
  `\`${span}\` names \`${part}\`, which is not in the code; name it as it is now ${OTHER}`;
const notAFile = (span: string) =>
  `\`${span}\` is not a file of this repository; name the file as it is now (one another program writes goes without backticks)`;

interface Comment {
  readonly start: number;
  readonly end: number;
  /** What it says: an inline template's escaped backticks read as backticks. */
  readonly text: string;
}

interface CodeFile {
  readonly path: string;
  readonly text: string;
  readonly comments: readonly Comment[];
}

interface Problem {
  readonly line: number;
  /** Orders the problems of one line; a line's width comes after the rest. */
  readonly place: number;
  readonly message: string;
}

/**
 * The words of the code (the runs of an identifier's characters, and those runs with hyphens) and
 * the member chains its scripts read, their names joined by plain dots.
 */
interface Code {
  readonly words: ReadonlySet<string>;
  readonly kebab: ReadonlySet<string>;
  readonly chains: ReadonlySet<string>;
}

interface Repository {
  readonly paths: readonly string[];
  readonly extensions: ReadonlySet<string>;
  readonly code: Code;
}

/**
 * The problems of the comments, one line each (`<path>:<line>: …`), by file in the order of
 * `paths`, then by line: every name in backticks the repository does not hold (every part of a
 * dotted name), every piece of history and every line wider than the formatter's 100 columns.
 * The comments read are those of scripts, stylesheets and templates, an Angular component's
 * inline template included.
 *
 * `paths` are the repository's files; `read` gives a file's text, or nothing for one with none (an
 * image), and is never called for documentation (`.md`) or npm's lock files, which are no code. The
 * comments of `notCode` are checked, but its text is no code (a test's strings, which name anything
 * to try the check). A name is checked against the code: every text read, comments left out. A path
 * of the repository, the end of one after a `/` or one relative to the comment's file (`./`,
 * `../`), maybe with a line, a range of lines or a line and column, is accepted whatever its shape;
 * any other name with an extension of the repository is a file that is not (one starting with a
 * dot only when it holds a `/`), unless a script reads it as a member chain (`express.json`). Each
 * part of a dotted name must be a whole word of the code, with its hyphens when it holds a hyphen
 * or a `$` or is a class: an identifier, a member chain or a call (never the arguments), a class
 * selector (`.notice.warn`), a custom property, a Sass variable or a module's member
 * (`controls.$least-target`), a lower-case word with hyphens. Anything else in backticks (a
 * literal, a format, a value, a snippet with spaces) is left alone. A name in backticks inside
 * double quotes is checked too; a lone backtick there is quoted.
 *
 * History is found in the prose, outside backticks and double quotes: a `YYYY-MM-DD` date between
 * brackets, "owner" followed by a verb of deciding, and an issue number (`#` and digits, so a
 * colour of digits goes in backticks). A backtick or a double quote, straight or curly, that pairs
 * with none is reported, as the check cannot tell what it holds. A line is measured as the
 * formatter measures it (a wide character takes two columns); a comment alone on its line that is
 * one word (an address) is left alone, as nothing can wrap it.
 */
export function commentProblems(
  paths: readonly string[],
  read: (path: string) => string | undefined,
  notCode: ReadonlySet<string> = new Set(),
): string[] {
  const files: CodeFile[] = [];
  for (const path of paths) {
    const text = isCode(path) ? read(path) : undefined;
    if (text !== undefined) files.push({ path, text, comments: commentsOf(path, text) });
  }
  const repository: Repository = {
    paths,
    extensions: new Set(paths.map((path) => extname(path))),
    code: codeOf(files.filter(({ path }) => !notCode.has(path))),
  };
  return files.flatMap(({ path, text, comments }) =>
    problemsOf({ path, text, comments }, repository)
      .sort((a, b) => a.line - b.line || a.place - b.place)
      .map(({ line, message }) => `${path}:${String(line)}: ${message}`),
  );
}

const SCRIPT = /\.[cm]?[jt]s$/;

function isCode(path: string): boolean {
  return !path.endsWith('.md') && path.split('/').at(-1) !== 'package-lock.json';
}

function commentsOf(path: string, text: string): readonly Comment[] {
  if (SCRIPT.test(path)) return joined(scriptComments(path, text), text);
  if (/\.s?css$/.test(path)) return joined(styleComments(text), text);
  if (path.endsWith('.html')) return joined(templateComments(text, 0, text), text);
  return [];
}

/** Comments on consecutive lines read as one, so that a sentence can run over their lines. */
function joined(comments: readonly Comment[], text: string): Comment[] {
  const blocks: Comment[] = [];
  for (const comment of comments) {
    const last = blocks.at(-1);
    const between = text.slice(last?.end, comment.start);
    if (last && /^[ \t]*\n[ \t]*$/.test(between)) {
      blocks[blocks.length - 1] = {
        start: last.start,
        end: comment.end,
        text: last.text + between + comment.text,
      };
    } else blocks.push(comment);
  }
  return blocks;
}

function scriptComments(path: string, text: string): Comment[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found = new Map<number, Comment>();
  const visit = (node: ts.Node): void => {
    if (isInlineTemplate(node, source)) {
      const value = node.initializer;
      const start = value.getStart(source);
      for (const comment of templateComments(value.getText(source), start, text)) {
        found.set(comment.start, { ...comment, text: comment.text.replaceAll('\\`', '`') });
      }
    }
    // A token can carry a JSDoc as its child (the end of the file does): it is still a leaf.
    const children = node.getChildren(source).filter((child) => !ts.isJSDoc(child));
    if (children.length > 0) {
      children.forEach(visit);
      return;
    }
    // A leaf's own leading trivia holds the comments before it, the one beside the code before
    // it included; comments inside an empty block are those of its closing brace.
    const ranges = [
      ...(ts.getLeadingCommentRanges(text, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(text, node.pos) ?? []),
    ];
    for (const { pos, end } of ranges)
      found.set(pos, { start: pos, end, text: text.slice(pos, end) });
  };
  visit(source);
  return [...found.values()].sort((a, b) => a.start - b.start);
}

function isInlineTemplate(node: ts.Node, source: ts.SourceFile): node is ts.PropertyAssignment {
  if (!ts.isPropertyAssignment(node)) return false;
  const call = node.parent.parent;
  return (
    node.name.getText(source) === 'template' &&
    ts.isCallExpression(call) &&
    ts.isDecorator(call.parent) &&
    call.expression.getText(source) === 'Component'
  );
}

function styleComments(text: string): Comment[] {
  const found: Comment[] = [];
  let at = 0;
  while (at < text.length) {
    const character = text[at];
    if (character === '"' || character === "'") {
      at++;
      while (at < text.length && text[at] !== character) at += text[at] === '\\' ? 2 : 1;
      at++;
    } else if (unquotedUrlAt(text, at)) {
      at = endOf(text, ')', at) + 1;
    } else if (text.startsWith('/*', at)) {
      const end = Math.min(endOf(text, '*/', at + 2) + 2, text.length);
      found.push({ start: at, end, text: text.slice(at, end) });
      at = end;
    } else if (text.startsWith('//', at)) {
      const end = endOf(text, '\n', at);
      found.push({ start: at, end, text: text.slice(at, end) });
      at = end;
    } else at++;
  }
  return found;
}

const UNQUOTED_URL = /url\(\s*[^'"\s]/iy;

function unquotedUrlAt(text: string, at: number): boolean {
  UNQUOTED_URL.lastIndex = at;
  return UNQUOTED_URL.test(text);
}

function endOf(text: string, searched: string, from: number): number {
  const found = text.indexOf(searched, from);
  return found === -1 ? text.length : found;
}

/** The HTML comments of `html`, which starts at `offset` of the file's `text`. */
function templateComments(html: string, offset: number, text: string): Comment[] {
  return Array.from(html.matchAll(/<!--[\s\S]*?-->/g), (match) => {
    const start = offset + match.index;
    return {
      start,
      end: start + match[0].length,
      text: text.slice(start, start + match[0].length),
    };
  });
}

function codeOf(files: readonly CodeFile[]): Code {
  const words = new Set<string>();
  const kebab = new Set<string>();
  const chains = new Set<string>();
  for (const { path, text, comments } of files) {
    const pieces: string[] = [];
    let from = 0;
    for (const { start, end } of comments) {
      pieces.push(text.slice(from, start));
      from = end;
    }
    const code = [...pieces, text.slice(from)].join(' ');
    for (const [word] of code.matchAll(/[\w$]+/g)) words.add(word);
    for (const [word] of code.matchAll(/[\w$-]+/g)) kebab.add(word);
    if (SCRIPT.test(path))
      chainsOf(ts.createSourceFile(path, text, ts.ScriptTarget.Latest), chains);
  }
  return { words, kebab, chains };
}

function chainsOf(node: ts.Node, chains: Set<string>): void {
  if (ts.isPropertyAccessExpression(node)) chains.add(namesOf(node));
  ts.forEachChild(node, (child) => {
    chainsOf(child, chains);
  });
}

function namesOf(node: ts.Expression): string {
  if (ts.isPropertyAccessExpression(node)) {
    const left = namesOf(node.expression);
    return left === '' ? node.name.text : `${left}.${node.name.text}`;
  }
  if (ts.isNonNullExpression(node)) return namesOf(node.expression);
  return ts.isIdentifier(node) ? node.text : '';
}

function problemsOf({ path, text, comments }: CodeFile, repository: Repository): Problem[] {
  const starts = lineStarts(text);
  const lineAt = (offset: number) => lineOf(starts, offset);
  const problems: Problem[] = [];
  for (const comment of comments) {
    const first = lineAt(comment.start);
    const lineIn = (index: number) => first + (comment.text.slice(0, index).split('\n').length - 1);
    for (const quoted of comment.text.matchAll(QUOTED)) {
      const spans = quoted[0].startsWith('`')
        ? [quoted]
        : Array.from(quoted[0].matchAll(/`[^`]*`/g));
      for (const span of spans) {
        const at = span === quoted ? span.index : quoted.index + span.index;
        for (const message of nameProblems(span[0].slice(1, -1), path, repository)) {
          problems.push({ line: lineIn(at), place: comment.start + at, message });
        }
      }
    }
    const prose = proseOf(comment.text);
    for (const { index, text } of historyOf(prose)) {
      const quoted = text.replace(/\s+/g, ' ');
      const colour = quoted.startsWith('#') ? '; a colour goes in backticks' : '';
      problems.push({
        line: lineIn(index),
        place: comment.start + index,
        message: `tells who decided or when (\`${quoted}\`); git and the issues keep that${colour}`,
      });
    }
    for (const match of prose.matchAll(/[`"“”]/g)) {
      const what = UNPAIRED[match[0] as keyof typeof UNPAIRED];
      problems.push({
        line: lineIn(match.index),
        place: comment.start + match.index,
        message: `${what} with no pair: the check cannot tell names and quotes from the prose around it; pair it or write it otherwise`,
      });
    }
  }
  return [...problems, ...longLines(text, starts, comments)];
}

const PART = String.raw`(?:[A-Za-z_$][\w$]*|(?:--|\$)[A-Za-z_][\w-]*|[a-z][a-z0-9]*(?:-[a-z0-9]+)+)`;
/** With a space in its brackets it is a function of CSS (`rgb(r, g, b)`), a value. */
const NAME = new RegExp(String.raw`^(${PART}(?:\.${PART})*)(?:\(\S*\))?$`);
const SELECTOR = /^(?:\.[A-Za-z_-][\w-]*)+$/;

function nameProblems(
  span: string,
  file: string,
  { paths, extensions, code }: Repository,
): string[] {
  const named = span.replace(/:\d+(?:[-:]\d+)*$/, '');
  const known =
    named.startsWith('./') || named.startsWith('../')
      ? paths.includes(posix.join(posix.dirname(file), named))
      : paths.some((path) => path === named || path.endsWith(`/${named}`));
  if (known) return [];
  // Without a folder, a name starting with a dot (`.spec.ts`) reads as a compound selector.
  if (
    /^[\w@.][\w@./-]*\.[A-Za-z0-9]+$/.test(named) &&
    extensions.has(extname(named)) &&
    (!named.startsWith('.') || named.includes('/')) &&
    ![...code.chains].some((chain) => `.${chain}.`.includes(`.${named}.`))
  ) {
    return [notAFile(named)];
  }
  const selector = SELECTOR.test(span);
  const name = selector ? span.slice(1) : NAME.exec(span)?.[1];
  if (name === undefined) return [];
  return name
    .split('.')
    .filter((part) => !(selector || /[-$]/.test(part) ? code.kebab : code.words).has(part))
    .map((part) =>
      span.replace(/^\./, '') === part ? notInCode(span) : partNotInCode(span, part),
    );
}

function historyOf(prose: string): { index: number; text: string }[] {
  const found = HISTORY.flatMap((pattern) =>
    Array.from(prose.matchAll(pattern), (match) => ({ index: match.index, text: match[0] })),
  );
  const open: { index: number; dated: boolean }[] = [];
  for (const { 0: token, index } of prose.matchAll(/[()]|\b\d{4}-\d{2}-\d{2}\b/g)) {
    if (token === '(') open.push({ index, dated: false });
    else if (token === ')') {
      const pair = open.pop();
      if (pair?.dated) found.push({ index: pair.index, text: prose.slice(pair.index, index + 1) });
    } else {
      const innermost = open.at(-1);
      if (innermost) innermost.dated = true;
    }
  }
  return found;
}

const HISTORY = [
  /\bowner\s+(?:[a-z]+\s+)?(?:approved|decided|chose|asked|wanted|agreed|preferred|said)\b/gi,
  /(?<!&)#\d+(?!\w)/g,
];

/** A comment's marker written as a word of its own: `//`, `/**`, a JSDoc line's `*`, `-->`. */
const MARKER = /(?<=^|\s)(?:\/\/+|\/\*+|\*+\/?|<!--|-->)(?=\s|$)/g;

const UNPAIRED = {
  '`': 'a backtick',
  '"': 'a double quote',
  '“': 'an opening quote',
  '”': 'a closing quote',
} as const;

/**
 * Backticks and double quotes pair in one pass, so that the names and the prose read the same
 * pairs: a quote holds its backticks (a lone one is quoted), a span in backticks its quotes.
 */
const QUOTED = /`[^`]*`|"[^"]*"|“[^”]*”/g;

/**
 * The comment with each pair of backticks or quotes, marks and all, and its markers blanked: its
 * indexes kept.
 */
function proseOf(comment: string): string {
  const blank = (found: string) => found.replace(/[^\n]/g, ' ');
  return comment.replace(QUOTED, blank).replace(MARKER, blank);
}

function longLines(
  text: string,
  starts: readonly number[],
  comments: readonly Comment[],
): Problem[] {
  const reported = new Set<number>();
  const problems: Problem[] = [];
  for (const { start, end } of comments) {
    for (
      let line = lineOf(starts, start);
      line <= lineOf(starts, Math.max(start, end - 1));
      line++
    ) {
      const from = starts[line - 1] ?? 0;
      const to = endOf(text, '\n', from);
      const whole = text.slice(from, to);
      const width = util.getStringWidth(whole);
      const own = text.slice(Math.max(start, from), Math.min(end, to));
      if (width <= MAX_WIDTH || reported.has(line) || isOneWord(whole, own)) continue;
      reported.add(line);
      problems.push({
        line,
        place: Infinity,
        message: `a line of ${String(width)} columns, over ${String(MAX_WIDTH)}; wrap the comment`,
      });
    }
  }
  return problems;
}

function isOneWord(line: string, own: string): boolean {
  return line.trim() === own.trim() && !/\s/.test(own.replace(MARKER, '').trim());
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (const match of text.matchAll(/\n/g)) starts.push(match.index + 1);
  return starts;
}

/** The line, from 1, that holds `offset`. */
function lineOf(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((starts[middle] ?? 0) <= offset) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}
