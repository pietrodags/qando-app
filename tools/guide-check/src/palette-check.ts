import { styleComments } from './style-comments.ts';

const PALETTE = 'apps/web/src/styles/_palette.scss';
const TOKENS = 'apps/web/src/styles/_tokens.scss';

/**
 * Every read of a palette colour (a `var()` of a name `_palette.scss` declares) in a stylesheet but
 * `_tokens.scss`, one line each (`<path>:<line>: …`), by file in the order of `paths`, then by
 * place; empty when there is none. Comments and strings are left out. `read` gives a file's text,
 * or nothing for one with none, and is called only for stylesheets (`.scss`, `.css`). Without the
 * palette's file, that alone is reported.
 */
export function paletteProblems(
  paths: readonly string[],
  read: (path: string) => string | undefined,
): string[] {
  const declared = paths.includes(PALETTE) ? read(PALETTE) : undefined;
  if (declared === undefined) {
    return [
      `${PALETTE}: missing; the palette's colours are declared there, and the check reads their names from it`,
    ];
  }
  const palette = new Set(
    Array.from(codeOf(declared).matchAll(/(--[\w-]+)\s*:/g), ([, name]) => name),
  );
  return paths
    .filter((path) => /\.s?css$/.test(path) && path !== TOKENS)
    .flatMap((path) => {
      const text = path === PALETTE ? declared : read(path);
      if (text === undefined) return [];
      const why =
        path === PALETTE
          ? "; the palette's colours are written as values, never read from another"
          : ', a colour of the palette, which only _tokens.scss reads; read the token there that says what the colour is for';
      const code = codeOf(text);
      return Array.from(code.matchAll(/var\(\s*(--[\w-]+)/gi))
        .filter(([, name]) => palette.has(name))
        .map(({ index, 1: name }) => {
          const line = code.slice(0, index).split('\n').length;
          return `${path}:${String(line)}: reads \`${name}\`${why}`;
        });
    });
}

/** The text with its comments and strings turned to spaces but their line breaks. */
function codeOf(text: string): string {
  let code = text;
  for (const { start, end } of styleComments(text)) code = blank(code, start, end);
  for (const { index, 0: string } of code.matchAll(/(["'])(?:\\.|(?!\1)[^\\])*\1/g)) {
    code = blank(code, index, index + string.length);
  }
  return code;
}

function blank(text: string, start: number, end: number): string {
  return text.slice(0, start) + text.slice(start, end).replace(/[^\n]/g, ' ') + text.slice(end);
}
