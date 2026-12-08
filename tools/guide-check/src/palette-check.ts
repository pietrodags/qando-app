import { styleComments } from './style-comments.ts';

const PALETTE = 'apps/web/src/styles/_palette.scss';
const TOKENS = 'apps/web/src/styles/_tokens.scss';

/**
 * Every read of a palette colour (a `var()` of a name `_palette.scss` declares) in a stylesheet but
 * `_tokens.scss`, one line each (`<path>:<line>: …`), by file in the order of `paths`, then by
 * place; empty when there is none. Comments are left out. `read` gives a file's text, or nothing
 * for one with none, and is called only for stylesheets (`.scss`, `.css`). Without the palette's
 * file, that alone is reported.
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
    Array.from(withoutComments(declared).matchAll(/(--[\w-]+)\s*:/g), ([, name]) => name),
  );
  return paths
    .filter((path) => /\.s?css$/.test(path) && path !== PALETTE && path !== TOKENS)
    .flatMap((path) => {
      const text = read(path);
      if (text === undefined) return [];
      const code = withoutComments(text);
      return Array.from(code.matchAll(/var\(\s*(--[\w-]+)/g))
        .filter(([, name]) => palette.has(name))
        .map(({ index, 1: name }) => {
          const line = code.slice(0, index).split('\n').length;
          return `${path}:${String(line)}: reads \`${name}\`, a colour of the palette, which only _tokens.scss reads; read the token there that says what the colour is for`;
        });
    });
}

/** The text with each comment's characters but its line breaks turned to spaces. */
function withoutComments(text: string): string {
  let code = text;
  for (const { start, end } of styleComments(text)) {
    code = code.slice(0, start) + code.slice(start, end).replace(/[^\n]/g, ' ') + code.slice(end);
  }
  return code;
}
