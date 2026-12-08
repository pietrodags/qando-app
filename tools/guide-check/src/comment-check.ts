import { extname } from 'node:path';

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
  /** Where it is in the file's text. */
  readonly start: number;
  readonly end: number;
  /** What it says: an inline template's escaped backticks read as backticks. */
  readonly text: string;
}

interface CodeFile {
  readonly path: string;
  readonly text: string;
  /** None for a kind of file whose comments are not read. */
  readonly comments: readonly Comment[] | undefined;
}

interface Problem {
  readonly line: number;
  /** Orders the problems of one line; a line's width comes after the rest. */
  readonly place: number;
  readonly message: string;
}

/** The words of the code: the runs of an identifier's characters, and those runs with hyphens. */
interface Code {
  readonly words: ReadonlySet<string>;
  readonly kebab: ReadonlySet<string>;
}

interface Repository {
  readonly paths: readonly string[];
  readonly extensions: ReadonlySet<string>;
  readonly code: Code;
}

/**
 * Every comment that names in backticks something the repository does not hold, tells who decided
 * something or when, or has a line wider than the formatter's 100 columns, one line each
 * (`<path>:<line>: …`), by file in the order of `paths`, then by line. The comments read are
 * those of scripts, stylesheets and templates, an Angular component's inline template included.
 *
 * `paths` are the repository's files; `read` gives a file's text, or nothing for one with none (an
 * image), and is never called for documentation (`.md`) or npm's lock files, which are no code. A
 * name is checked against the code: every text read, comments left out. A file name (a name with
 * an extension of the repository, maybe with a line) must be a path or the end of one after a
 * `/`; an identifier, a member chain or a call (each part, never the arguments), a class selector,
 * a custom property, a Sass variable or a lower-case word with hyphens must be a whole word of the
 * code. Anything else in backticks (a literal, a format, a value, a snippet with spaces) is left
 * alone.
 *
 * History is found in the prose, outside backticks and double quotes: a `YYYY-MM-DD` date between
 * brackets, "owner" followed by a verb of deciding, and an issue number (`#` and up to five
 * digits). A line is measured as the formatter measures it (a wide character takes two columns);
 * a comment alone on its line that is one word (an address) is left alone, as nothing can wrap it.
 */
export function commentProblems(
  paths: readonly string[],
  read: (path: string) => string | undefined,
): string[] {
  const files: CodeFile[] = [];
  for (const path of paths) {
    const text = isCode(path) ? read(path) : undefined;
    if (text !== undefined) files.push({ path, text, comments: commentsOf(path, text) });
  }
  const repository: Repository = {
    paths,
    extensions: new Set(paths.map((path) => extname(path))),
    code: codeOf(files),
  };
  return files.flatMap(({ path, text, comments }) =>
    problemsOf(text, comments ?? [], repository)
      .sort((a, b) => a.line - b.line || a.place - b.place)
      .map(({ line, message }) => `${path}:${String(line)}: ${message}`),
  );
}

function isCode(path: string): boolean {
  return !path.endsWith('.md') && path.split('/').at(-1) !== 'package-lock.json';
}

function commentsOf(path: string, text: string): readonly Comment[] | undefined {
  if (/\.[cm]?[jt]s$/.test(path)) return joined(scriptComments(path, text), text);
  if (/\.s?css$/.test(path)) return joined(styleComments(text), text);
  if (path.endsWith('.html')) return joined(templateComments(text, 0, text), text);
  return undefined;
}

/** Comments on consecutive lines read as one, so that a sentence can run over their lines. */
function joined(comments: readonly Comment[], text: string): Comment[] {
  const blocks: Comment[] = [];
  for (const comment of comments) {
    const last = blocks.at(-1);
    const between = last && text.slice(last.end, comment.start);
    if (last && between !== undefined && /^[ \t]*\n[ \t]*$/.test(between)) {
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
      const literal = node.initializer;
      const start = literal.getStart(source);
      for (const comment of templateComments(literal.getText(source), start, text)) {
        found.set(comment.start, { ...comment, text: comment.text.replaceAll('\\`', '`') });
      }
    }
    // A token can carry a JSDoc as its child (the end of the file does): it is still a leaf.
    const children = node.getChildren(source).filter((child) => !isJSDoc(child));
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

function isJSDoc(node: ts.Node): boolean {
  return node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;
}

function isInlineTemplate(
  node: ts.Node,
  source: ts.SourceFile,
): node is ts.PropertyAssignment & { initializer: ts.StringLiteralLike } {
  if (!ts.isPropertyAssignment(node) || !ts.isStringLiteralLike(node.initializer)) return false;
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
    } else if (/^url\(\s*[^'"\s]/i.test(text.slice(at, at + 6))) {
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

/** Where `searched` starts from `from` on, or the end of the text. */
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
  for (const { text, comments } of files) {
    const pieces: string[] = [];
    let from = 0;
    for (const { start, end } of comments ?? []) {
      pieces.push(text.slice(from, start));
      from = end;
    }
    const code = [...pieces, text.slice(from)].join(' ');
    for (const [word] of code.matchAll(/[\w$]+/g)) words.add(word);
    for (const [word] of code.matchAll(/[\w$-]+/g)) kebab.add(word);
  }
  return { words, kebab };
}

function problemsOf(text: string, comments: readonly Comment[], repository: Repository): Problem[] {
  const starts = lineStarts(text);
  const lineAt = (offset: number) => lineOf(starts, offset);
  const problems: Problem[] = [];
  for (const comment of comments) {
    const first = lineAt(comment.start);
    const lineIn = (index: number) => first + (comment.text.slice(0, index).split('\n').length - 1);
    for (const match of comment.text.matchAll(/`[^`]*`/g)) {
      for (const message of nameProblems(match[0].slice(1, -1), repository)) {
        problems.push({ line: lineIn(match.index), place: comment.start + match.index, message });
      }
    }
    for (const match of historyIn(comment.text)) {
      const quoted = match[0].replace(/\s+/g, ' ');
      problems.push({
        line: lineIn(match.index),
        place: comment.start + match.index,
        message: `tells who decided or when (\`${quoted}\`); git and the issues keep that`,
      });
    }
  }
  return [...problems, ...longLines(text, starts, comments)];
}

function nameProblems(span: string, { paths, extensions, code }: Repository): string[] {
  // A file may be named with a line (`main.ts:12`).
  const file = /^([\w@][\w@./-]*\.[A-Za-z0-9]+)(?::\d+)?$/.exec(span)?.[1];
  if (file !== undefined && extensions.has(extname(file))) {
    return paths.some((path) => path === file || path.endsWith(`/${file}`)) ? [] : [notAFile(file)];
  }
  const kebab = /^\.([A-Za-z_-][\w-]*)$/.exec(span)?.[1] ?? (isKebab(span) ? span : undefined);
  if (kebab !== undefined) {
    return code.kebab.has(kebab) ? [] : [notInCode(span)];
  }
  // With a space in its brackets it is a function of CSS (`rgb(r, g, b)`), a value.
  const chain = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?:\(\S*\))?$/.exec(span)?.[1];
  if (chain === undefined) return [];
  return chain
    .split('.')
    .filter((part) => !code.words.has(part))
    .map((part) => (part === span ? notInCode(span) : partNotInCode(span, part)));
}

/** A custom property, a Sass variable, or a lower-case word with hyphens (not a format). */
function isKebab(span: string): boolean {
  return /^(?:--|\$)[A-Za-z_][\w-]*$/.test(span) || /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(span);
}

const HISTORY = [
  /\([^()]*\b\d{4}-\d{2}-\d{2}\b[^()]*\)/g,
  /\bowner\s+(?:[a-z]+\s+)?(?:approved|decided|chose|asked|wanted|agreed|preferred|said)\b/gi,
  /(?<![\w&#])#\d{1,5}(?!\w)/g,
];

/** The history told in a comment's prose: its markers, code spans and quotes are blanked first. */
function historyIn(comment: string): RegExpExecArray[] {
  const blank = (found: string) => found.replace(/[^\n]/g, ' ');
  const prose = comment
    .replace(/`[^`]*`|"[^"]*"|“[^”]*”/g, blank)
    .replace(
      /^([ \t]*)(\/\/+|\/\*+|\*+(?!\/)|<!--)/gm,
      (_, indent: string, marker: string) => indent + blank(marker),
    )
    .replace(/\*+\/|-->/g, blank);
  return HISTORY.flatMap((pattern) => Array.from(prose.matchAll(pattern)));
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

/** Whether the comment is alone on its line and says one word there, which no wrapping shortens. */
function isOneWord(line: string, own: string): boolean {
  const words = own
    .replace(/^\s*(?:\/\/+|\/\*+|\*+(?!\/)|<!--)/, '')
    .replace(/(?:\*+\/|-->)\s*$/, '')
    .trim();
  return line.trim() === own.trim() && !/\s/.test(words);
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
