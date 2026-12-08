import { describe, expect, it } from 'vitest';

import { paletteProblems } from './palette-check.ts';

const PALETTE = 'apps/web/src/styles/_palette.scss';
const TOKENS = 'apps/web/src/styles/_tokens.scss';

const palette = `// Raw colours.
:root {
  --q-white: #fff;
  --q-green-300: #74d7b2;

  /* A hue apart. */
  --q-red-800: #9c1f1f;
}
`;

const tokens = `:root {
  --q-surface: var(--q-white);
  --q-on-scrim: var( --q-white );
}
`;

function check(files: Record<string, string>): string[] {
  const all: Record<string, string> = { [PALETTE]: palette, [TOKENS]: tokens, ...files };
  return paletteProblems(Object.keys(all), (path) => all[path]);
}

function reads(path: string, line: number, name: string): string {
  return `${path}:${String(line)}: reads \`${name}\`, a colour of the palette, which only _tokens.scss reads; read the token there that says what the colour is for`;
}

describe('paletteProblems', () => {
  it('passes stylesheets that read only the semantic tokens, and the tokens file that reads the palette', () => {
    expect(
      check({ 'apps/web/src/app/card.scss': '.card {\n  background: var(--q-surface);\n}\n' }),
    ).toEqual([]);
  });

  it('reports every read of a palette colour, with its place, in a value or a custom property', () => {
    const css = `.a {
  color: var(--q-red-800);
  box-shadow: 0 0 0 1px var(--q-white), 0 0 0 2px var(--q-surface);
  --band: var( --q-green-300 );
  border-inline: var(--q-white) var(--q-white);
}
`;

    expect(check({ 'apps/web/src/app/a.scss': css })).toEqual([
      reads('apps/web/src/app/a.scss', 2, '--q-red-800'),
      reads('apps/web/src/app/a.scss', 3, '--q-white'),
      reads('apps/web/src/app/a.scss', 4, '--q-green-300'),
      reads('apps/web/src/app/a.scss', 5, '--q-white'),
      reads('apps/web/src/app/a.scss', 5, '--q-white'),
    ]);
  });

  it('reads every stylesheet of the repository, CSS too, by file in the order given', () => {
    expect(
      check({
        'e2e/report.css': '.r { color: var(--q-white); }\n',
        'apps/web/src/styles/_calendar.scss':
          '.c {}\n.d { mask: linear-gradient(var(--q-white) 0 0); }\n',
      }),
    ).toEqual([
      reads('e2e/report.css', 1, '--q-white'),
      reads('apps/web/src/styles/_calendar.scss', 2, '--q-white'),
    ]);
  });

  it('takes as the palette only what its file declares, whole names', () => {
    const css =
      '.a { color: var(--q-white-ish); background: var(--q-grey-700); fill: var(--q-surface); }\n';

    expect(check({ 'apps/web/src/app/a.scss': css })).toEqual([]);
  });

  it('leaves out what comments say, in the stylesheets and in the palette, and counts lines across them', () => {
    const withComments = `/* Not
   var(--q-white) */
.a { color: var(--q-text); } // var(--q-green-300)
.b {
  background: url(https://a.example/x.png), var(--q-red-800);
}
`;
    const commentedPalette = `:root {\n  // --q-text: #555;\n  --q-white: #fff;\n  --q-red-800 : #9c1f1f;\n}\n`;

    expect(
      paletteProblems([PALETTE, 'apps/web/src/app/a.scss'], (path) =>
        path === PALETTE ? commentedPalette : withComments,
      ),
    ).toEqual([reads('apps/web/src/app/a.scss', 5, '--q-red-800')]);
  });

  it('leaves out what strings say, and reads var() written in any case', () => {
    const css = `.a {
  content: "var(--q-white)";
  quotes: 'var(--q-red-800)' "\\"var(--q-white)";
  color: VAR(--q-green-300);
  background: Var(--q-white);
}
`;

    expect(check({ 'apps/web/src/app/a.scss': css })).toEqual([
      reads('apps/web/src/app/a.scss', 4, '--q-green-300'),
      reads('apps/web/src/app/a.scss', 5, '--q-white'),
    ]);
  });

  it('reads a string continued on the next line as one, and what follows it as code', () => {
    const css = `.a {
  content: "a\\
var(--q-white)";
  color: var(--q-red-800);
  quotes: "b";
}
`;

    expect(check({ 'apps/web/src/app/a.scss': css })).toEqual([
      reads('apps/web/src/app/a.scss', 4, '--q-red-800'),
    ]);
  });

  it('reads only the var() function, and a custom property by its whole name', () => {
    const css =
      '.a { color: get-var(--q-white); fill: my_var(--q-white); stroke: var(--q-whiteé); }\n';

    expect(check({ 'apps/web/src/app/a.scss': css })).toEqual([]);
  });

  it('reports every custom property the palette reads, of its own or a token, as it holds raw values only', () => {
    const files: Record<string, string> = {
      [PALETTE]:
        ':root {\n  --q-white: #fff;\n  --q-paper: var(--q-white);\n  --q-mist: var(--q-surface);\n}\n',
      [TOKENS]: tokens,
    };

    expect(paletteProblems(Object.keys(files), (path) => files[path])).toEqual([
      `${PALETTE}:3: reads \`--q-white\`; the palette's colours are written as values, never read from a custom property`,
      `${PALETTE}:4: reads \`--q-surface\`; the palette's colours are written as values, never read from a custom property`,
    ]);
  });

  it('reads no file but the stylesheets, and leaves a binary one alone', () => {
    const files: Record<string, string | undefined> = {
      [PALETTE]: palette,
      [TOKENS]: tokens,
      'apps/web/src/app/a.ts': "host.style.color = 'var(--q-white)';\n",
      'apps/web/src/app/a.html': '<p style="color: var(--q-white)"></p>\n',
      'apps/web/src/app/a.scss.ts': "export const tip = 'var(--q-white)';\n",
      'docs/design-tokens.md': '`var(--q-white)`\n',
      'apps/web/src/app/odd.scss': undefined,
    };
    const read = (path: string) => {
      if (!/\.s?css$/.test(path)) throw new Error(`read ${path}`);
      return files[path];
    };

    expect(paletteProblems(Object.keys(files), read)).toEqual([]);
  });

  it('reports the palette file missing, which leaves nothing to check against', () => {
    const files: Record<string, string> = {
      [TOKENS]: tokens,
      'apps/web/src/app/a.scss': '.a { color: var(--q-white); }\n',
    };

    expect(paletteProblems(Object.keys(files), (path) => files[path])).toEqual([
      `${PALETTE}: missing; the palette's colours are declared there, and the check reads their names from it`,
    ]);
  });
});
