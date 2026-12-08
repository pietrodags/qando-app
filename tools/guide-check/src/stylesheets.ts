interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * Where each comment of a stylesheet starts and ends in `text`, in order: `/* … *\/` (to the end of
 * the text when unclosed) and `// …` to the end of its line, never inside a string or an unquoted
 * `url(…)`.
 */
export function styleComments(text: string): Span[] {
  return scan(text).comments;
}

/**
 * `text` with each comment and each string turned to spaces but its line breaks, so that a place
 * in the code is the same place in `text`. A string runs to its closing quote, past an escaped one
 * and an escaped line break.
 */
export function styleCode(text: string): string {
  let code = text;
  const { comments, strings } = scan(text);
  for (const { start, end } of [...comments, ...strings]) {
    code = code.slice(0, start) + code.slice(start, end).replace(/[^\n]/g, ' ') + code.slice(end);
  }
  return code;
}

function scan(text: string): { comments: Span[]; strings: Span[] } {
  const comments: Span[] = [];
  const strings: Span[] = [];
  let at = 0;
  while (at < text.length) {
    const character = text[at];
    if (character === '"' || character === "'") {
      const start = at;
      at++;
      while (at < text.length && text[at] !== character) at += text[at] === '\\' ? 2 : 1;
      at++;
      strings.push({ start, end: at });
    } else if (unquotedUrlAt(text, at)) {
      at = endOf(text, ')', at) + 1;
    } else if (text.startsWith('/*', at)) {
      const end = Math.min(endOf(text, '*/', at + 2) + 2, text.length);
      comments.push({ start: at, end });
      at = end;
    } else if (text.startsWith('//', at)) {
      const end = endOf(text, '\n', at);
      comments.push({ start: at, end });
      at = end;
    } else at++;
  }
  return { comments, strings };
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
