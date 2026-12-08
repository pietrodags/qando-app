/**
 * Where each comment of a stylesheet starts and ends in `text`, in order: `/* … *\/` (to the end of
 * the text when unclosed) and `// …` to the end of its line, never inside a string or an unquoted
 * `url(…)`.
 */
export function styleComments(text: string): { readonly start: number; readonly end: number }[] {
  const found: { start: number; end: number }[] = [];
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
      found.push({ start: at, end });
      at = end;
    } else if (text.startsWith('//', at)) {
      const end = endOf(text, '\n', at);
      found.push({ start: at, end });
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
