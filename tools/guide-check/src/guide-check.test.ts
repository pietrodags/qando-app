import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

import { guideProblems } from './guide-check.ts';

function repo(files: Record<string, string>) {
  return {
    paths: Object.keys(files),
    read: (path: string) => {
      const source = files[path];
      if (source === undefined) throw new Error(`not in the repository: ${path}`);
      return source;
    },
  };
}

function guide(sections: Record<string, string>): string {
  const body = Object.entries(sections)
    .map(([folder, text]) => `### \`${folder}\`\n\n${text}\n`)
    .join('\n');
  return `# Code guide\n\n## Flows\n\n### Vote\n\nA flow, not a folder.\n\n## Folders\n\n${body}`;
}

function row(line: string): string {
  return `| Component | Inputs → outputs | What |\n| --- | --- | --- |\n${line}`;
}

function problems(sections: Record<string, string>, files: Record<string, string>): string[] {
  const { paths, read } = repo(files);
  return guideProblems(guide(sections), paths, read);
}

describe('guideProblems', () => {
  describe('folders', () => {
    it('finds nothing when every folder has its section', () => {
      expect(
        problems(
          { '.': 'Root.', apps: 'Apps.', 'apps/api': 'The API.' },
          { 'package.json': '{}', 'apps/api/README.md': '# API' },
        ),
      ).toEqual([]);
    });

    it('asks a section for a folder that has none, including the folders in between', () => {
      expect(problems({ '.': 'Root.' }, { 'apps/api/README.md': '# API' })).toEqual([
        '✗ apps: the folder has no section in the guide',
        '✗ apps/api: the folder has no section in the guide',
      ]);
    });

    it('reports a section whose folder no longer exists', () => {
      expect(problems({ '.': 'Root.', old: 'Gone.' }, { 'package.json': '{}' })).toEqual([
        '✗ old: the section names a folder that no longer exists',
      ]);
    });

    it('reports a section that is twice in the guide', () => {
      const { paths, read } = repo({ 'package.json': '{}' });
      const twice = `## Folders\n\n### \`.\`\n\nRoot.\n\n### \`.\`\n\nRoot again.\n`;
      expect(guideProblems(twice, paths, read)).toEqual([
        '✗ .: the folder has more than one section in the guide',
      ]);
    });

    it('reads the sections of a folder together', () => {
      const { paths, read } = repo({
        'a.ts': 'export const vote = 1;\nexport const saveVote = 2;',
      });
      const twice = `## Folders\n\n### \`.\`\n\nSaves \`vote\`.\n\n### \`.\`\n\nAnd \`saveVote\`.\n`;
      expect(guideProblems(twice, paths, read)).toEqual([
        '✗ .: the folder has more than one section in the guide',
      ]);
    });

    it('lists the folders in path order, the root first', () => {
      expect(
        problems(
          {},
          { 'zeta/a.md': '', '.github/workflows/ci.yml': '', 'apps/x.md': '', 'README.md': '' },
        ),
      ).toEqual([
        '✗ .: the folder has no section in the guide',
        '✗ .github: the folder has no section in the guide',
        '✗ .github/workflows: the folder has no section in the guide',
        '✗ apps: the folder has no section in the guide',
        '✗ zeta: the folder has no section in the guide',
      ]);
    });

    it('takes only a heading that is exactly a path, as GitHub shows headings', () => {
      const { paths, read } = repo({ 'package.json': '{}' });
      const text = [
        '### `before-any-part`',
        '## Folders ',
        '### `.`',
        'Root.',
        '### `.` and more',
        '### see `elsewhere`',
        '### **`bold`**',
        '###',
        '### ![a picture](x.png) `pictured`',
        '# `top`',
        '#### `deeper`',
        '   ### `indented`',
        '',
        '    ### `code`',
        '',
        '> ### `quoted`',
        '',
        '### `spaced`   ',
      ].join('\n');
      expect(guideProblems(text, paths, read)).toEqual([
        '✗ indented: the section names a folder that no longer exists',
        '✗ quoted: the section names a folder that no longer exists',
        '✗ spaced: the section names a folder that no longer exists',
      ]);
    });

    it('needs no section for generated folders, even when they are committed', () => {
      expect(
        problems(
          { '.': 'Root.', apps: 'Apps.', 'apps/api': 'API.', 'apps/api/drizzle': 'Migrations.' },
          {
            'apps/api/drizzle/0000_init.sql': 'create table events ();',
            'apps/api/drizzle/meta/_journal.json': '{}',
            'apps/web/node_modules/x/index.ts': 'export const x = 1;',
            'dist/index.ts': 'export const y = 1;',
            'reports/a.ts': '',
            'test-results/a.ts': '',
            'e2e/.features-gen/a.ts': '',
            '.git/HEAD': '',
            'apps/web/.angular/cache/a.ts': '',
          },
        ),
      ).toEqual([]);
    });

    it('ignores the headings outside the Folders part and those without a path', () => {
      const { paths, read } = repo({ 'package.json': '{}' });
      const text = `## Flows\n\n### \`not-a-folder\`\n\n## Folders\n\n### \`.\`\n\nRoot.\n\n### Notes\n\nPlain.\n\n## Afterwards\n\n### \`also-not\`\n`;
      expect(guideProblems(text, paths, read)).toEqual([]);
    });
  });

  describe('the guide read as GitHub shows it', () => {
    const answers = [
      'export const saveVote = 1;',
      'export const vote = 2;',
      'export const HOLD_MS = 3;',
      'export const toggled = 4;',
    ].join('\n');
    const escape = (line: number) =>
      `✗ guide, line ${line}: "\\\\|", which a table on GitHub reads as an escaped "|": write it another way`;
    const html = (line: number) =>
      `✗ guide, line ${line}: HTML, which GitHub shows by rules of its own: write it in Markdown`;

    it('reports each line that holds HTML, once, before what it finds in the folders', () => {
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'Keeps <!-- `vote`, -->`saveVote`.',
              '',
              '<details>',
              '<summary>`toggled`</summary>',
              '',
              '| Name |',
              '| --- |',
              '| `HOLD_MS`<br>and <b>more</b> |',
            ].join('\n'),
          },
          { 'src/answers.ts': answers },
        ),
      ).toEqual([html(17), html(19), html(24)]);
    });

    it('reports each line with a "<" outside code that GitHub may take for the start of HTML', () => {
      const start = (line: number) =>
        `✗ guide, line ${line}: "<", which GitHub may take for the start of HTML: write it "\\<"`;
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'Reads the',
              '<source of truth, then `saveVote`.',
              '',
              '- <source file, line> and `vote`, < 3 and <? and <!',
              '',
              'Writes \\<source, `<source>`, &lt;source and <https://example.com>.',
              '',
              '| `HOLD_MS` | a</b |',
              '| --- | --- |',
            ].join('\n'),
          },
          {
            'src/a.ts':
              'export const saveVote = 1;\nexport const vote = 2;\nexport const HOLD_MS = 3;',
          },
        ),
      ).toEqual([start(18), start(20), start(24)]);
    });

    it('reads no heading after an HTML comment never closed, as Markdown reads none', () => {
      expect(
        problems(
          { '.': 'Root.\n\n<!-- to finish', src: '`helper`' },
          { 'package.json': '{}', 'src/helper.ts': 'export const helper = 1;' },
        ),
      ).toEqual([html(15), '✗ src: the folder has no section in the guide']);
    });

    it('reports a "\\\\|" outside a code block, which a table on GitHub reads apart', () => {
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              '| Name \\\\| more |',
              '| --- |',
              '| `vote` | `saveVote` |',
              '',
              '```js',
              "split('a\\\\|b')",
              '```',
              '',
              "    split('a\\\\|b')",
              '',
              'Ends with <br>.',
              '',
              'And a\\\\|b.',
            ].join('\n'),
          },
          { 'src/a.ts': 'export const vote = 1;\nexport const saveVote = 2;' },
        ),
      ).toEqual([escape(17), html(27), escape(29)]);
    });

    it('counts the lines of a "\\\\|" as Markdown does, a lone carriage return included', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'One\rtwo.\n\n```\ncode\n```\n\n| a \\\\| b |' },
          { 'package.json': '{}', 'src/notes.md': '' },
        ),
      ).toEqual([escape(24)]);
    });

    const noExports = { 'package.json': '{}', 'src/notes.md': '' };

    it('reports each line with a "[^" outside code, which GitHub may read as a footnote by rules of its own', () => {
      const footnote = (line: number) =>
        `✗ guide, line ${line}: "[^", which GitHub may read as a footnote by rules of its own: write the note in the text, or the brackets in code`;
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'Keeps `vote`, then [^x',
              'saveVote] here.',
              '',
              'See the note[^a\\]b].',
              '',
              '[^a\\]b]: The note.',
              '',
              'Writes `[^1]` in code.',
              '',
              '```md',
              '[^2]: A note in code.',
              '```',
              '',
              '    [^3]: Another.',
              '',
              'Then [\\^x and [&#94;y.',
            ].join('\n'),
          },
          noExports,
        ),
      ).toEqual([footnote(17), footnote(20), footnote(22), footnote(32)]);
    });

    it('reports each line with a word between colons outside code, which GitHub may show as an emoji', () => {
      const emoji = (line: number) =>
        `✗ guide, line ${line}: a word between colons, which GitHub may show as an emoji (":key:"): write it in code`;
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'Reads :key: first.',
              'Then the pair id:x:y, and :+1:.',
              '',
              'At 20:30, from 20:00–20:30, and :vote alone.',
              '',
              'Writes :vote\\: too.',
              '',
              'And &#58;to&#103;gled&#x3a; too.',
              '',
              'Calls `:key:` in code, and :key`x`: apart.',
              '',
              '```',
              ':key:',
              '```',
              '',
              '| A :t-rex: | B |',
              '| :---: | --- |',
            ].join('\n'),
          },
          noExports,
        ),
      ).toEqual([emoji(17), emoji(18), emoji(22), emoji(24), emoji(32)]);
    });

    it('reports each line with a "*" or "_" beside a "~", which GitHub reads past the "~"', () => {
      const tilde = (line: number) =>
        `✗ guide, line ${line}: "*" or "_" beside "~", which GitHub reads by other rules: put a space between them`;
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'Calls ~~save~~_Vote_.',
              'Then ~~a~~*b*.',
              'And _b_~~c~~.',
              'And *b*~~c~~.',
              '',
              'Plain ~~gone~~ and _vote_ apart, `~_x_` in code.',
            ].join('\n'),
          },
          noExports,
        ),
      ).toEqual([tilde(17), tilde(18), tilde(19), tilde(20)]);
    });

    it('reports each line with a "*", "_" or "~" beside a character neither printable ASCII nor a letter, number or mark', () => {
      const beside = (line: number) =>
        `✗ guide, line ${line}: "*", "_" or "~" beside a character that is neither printable ASCII nor a letter, number or mark ("→"), which GitHub may read by other rules: put a space between them`;
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'Inputs → outputs, then →_vote_.',
              'Then x*→vote*.',
              'And €~~gone~~.',
              'And _vote_→ too.',
              '',
              'Plain _vote_ and *vote* → done, `→_code_` in code, *vote*\tand more.',
              'Symbols of ASCII: +_vote_ and $*vote*, letters é_vote_, ٣_vote_ and e\u0301_vote_.',
              '',
              'An emoji: 🔑_vote_.',
              'Quotes «_vote_», then ⹒_vote_ and 𐄀_vote_.',
              'Spaces a\u2028_vote_, a\v_vote_ and a\uFEFF_vote_.',
              '',
              '```',
              '→_x_',
              '```',
            ].join('\n'),
          },
          noExports,
        ),
      ).toEqual([
        beside(17),
        beside(18),
        beside(19),
        beside(20),
        beside(25),
        beside(26),
        beside(27),
      ]);
    });

    it('reads a "<!--" written in code as text, not as HTML', () => {
      expect(
        problems(
          {
            '.': 'An example:\n\n```html\n<!-- never closed\n```',
            src: [
              'Writes `<!--` before `saveVote`, and `-->` after.',
              '',
              '```html',
              '<!-- `vote` -->',
              '```',
              '',
              '    <!-- `HOLD_MS`, `toggled` -->',
            ].join('\n'),
          },
          { 'src/answers.ts': answers },
        ),
      ).toEqual([]);
    });

    it('makes no section or part of a heading written in a code block', () => {
      expect(
        problems(
          { '.': 'An example:\n\n```md\n## Flows\n\n### `apps/old`\n```', src: '`helper`' },
          { 'package.json': '{}', 'src/helper.ts': 'export const helper = 1;' },
        ),
      ).toEqual([]);
    });

    it("reads no link's destination or title and no definition", () => {
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              'See [the page](#saveVote "vote") and ![HOLD_MS](x.png "toggled").',
              '',
              '[saveVote]: ./save.ts',
              '',
              'Keeps [`toggled`][HOLD_MS], and more.',
              '',
              '[HOLD_MS]: ./x.ts',
            ].join('\n'),
          },
          { 'src/answers.ts': answers },
        ),
      ).toEqual([
        '✗ src: export "saveVote" (answers.ts) is not in the guide',
        '✗ src: export "vote" (answers.ts) is not in the guide',
        '✗ src: export "HOLD_MS" (answers.ts) is not in the guide',
      ]);
    });

    it('reads no cell beyond the header of its table, as GitHub drops it', () => {
      expect(
        problems(
          { '.': 'Root.', src: '| Name |\n| --- |\n| `vote` | `saveVote` |' },
          { 'src/a.ts': 'export const vote = 1;\nexport const saveVote = 2;' },
        ),
      ).toEqual(['✗ src: export "saveVote" (a.ts) is not in the guide']);
    });

    it.each([
      ['a code span', 'Calls save`Vote`.'],
      ['an image', 'Calls save![a picture](x.png)Vote.'],
      ['a line break', 'Calls save\\\nVote.'],
      ['a cell', '| A | B |\n| --- | --- |\n| save | Vote |'],
      ['a header cell', '| save | Vote |\n| --- | --- |'],
      ['a byte order mark', 'Calls save\uFEFFVote.'],
      ['a block', 'Calls save\n\nVote.'],
    ])('reads the words on either side of %s apart, as GitHub shows them', (_, src) => {
      expect(problems({ '.': 'Root.', src }, { 'src/a.ts': 'export const saveVote = 1;' })).toEqual(
        ['✗ src: export "saveVote" (a.ts) is not in the guide'],
      );
    });

    it('reads the words on either side of bold, italics or a link as one, as GitHub shows them', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Calls save**Vote**, vo*te* and [to](#x)ggled.' },
          {
            'src/a.ts':
              'export const save = 1;\nexport const saveVote = 2;\nexport const vote = 3;\nexport const to = 4;',
          },
        ),
      ).toEqual([
        '✗ src: export "save" (a.ts) is not in the guide',
        '✗ src: export "to" (a.ts) is not in the guide',
      ]);
    });

    it('reads a guide that starts with a byte order mark', () => {
      const { paths, read } = repo({ 'package.json': '{}', 'src/helper.ts': '' });
      const text = '﻿## Folders\n\n### `.`\n\nRoot.\n\n### `src`\n\nSources.\n';
      expect(guideProblems(text, paths, read)).toEqual([]);
    });

    it('reads where the code is in a guide that starts with a byte order mark', () => {
      const { paths, read } = repo({ 'package.json': '{}', 'src/notes.md': '' });
      const text =
        '\uFEFF## Folders\n\n### `.`\n\nRoot.\n\n### `src`\n\nCalls →_`vote`.\n\nThen `→_vote_`.\n';
      expect(guideProblems(text, paths, read)).toEqual([
        '✗ guide, line 9: "*", "_" or "~" beside a character that is neither printable ASCII nor a letter, number or mark ("→"), which GitHub may read by other rules: put a space between them',
      ]);
    });

    it('reads a second byte order mark at the start as text, as GitHub shows it', () => {
      const { paths, read } = repo({ 'package.json': '{}', 'src/notes.md': '' });
      const text = '\uFEFF\uFEFF## Folders\n\n### `.`\n\nRoot.\n\n### `src`\n\nCalls →_`vote`.\n';
      expect(guideProblems(text, paths, read)).toEqual([
        '✗ guide, line 9: "*", "_" or "~" beside a character that is neither printable ASCII nor a letter, number or mark ("→"), which GitHub may read by other rules: put a space between them',
        '✗ .: the folder has no section in the guide',
        '✗ src: the folder has no section in the guide',
      ]);
    });

    it('reads where the code is after a byte order mark within the guide', () => {
      expect(
        problems({ '.': 'Root.', src: 'A\uFEFF mark, then `vote`_→ too.' }, noExports),
      ).toEqual([
        '✗ guide, line 17: "*", "_" or "~" beside a character that is neither printable ASCII nor a letter, number or mark ("→"), which GitHub may read by other rules: put a space between them',
      ]);
    });

    it('reads an address written as text as text', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'See "www.example.com" and a/ana@example.com for `vote`.' },
          { 'src/a.ts': 'export const vote = 1;' },
        ),
      ).toEqual([]);
    });
  });

  describe('exports', () => {
    it('finds nothing when every export is named in its folder section', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`toggled(answers)` and `Answers` and `MyVotes`, `HOLD_MS`.' },
          {
            'src/answers.ts': [
              'export type Answers = Record<string, string>;',
              'export function toggled(answers: Answers) { return answers; }',
              'export const HOLD_MS = 500;',
              'export class MyVotes {}',
            ].join('\n'),
          },
        ),
      ).toEqual([]);
    });

    it('reports each export its folder section does not name, with its file', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here, only toggledAll.' },
          {
            'src/answers.ts': [
              'export type Answers = Record<string, string>;',
              'export interface Option { id: string }',
              'export async function toggled() {}',
              'export function* pages() {}',
              'export const HOLD_MS = 500;',
              'export let counter = 0;',
              'export abstract class Base {}',
              'export enum Mode { A }',
              'export declare const injected: string;',
            ].join('\n'),
          },
        ),
      ).toEqual([
        '✗ src: export "Answers" (answers.ts) is not in the guide',
        '✗ src: export "Option" (answers.ts) is not in the guide',
        '✗ src: export "toggled" (answers.ts) is not in the guide',
        '✗ src: export "pages" (answers.ts) is not in the guide',
        '✗ src: export "HOLD_MS" (answers.ts) is not in the guide',
        '✗ src: export "counter" (answers.ts) is not in the guide',
        '✗ src: export "Base" (answers.ts) is not in the guide',
        '✗ src: export "Mode" (answers.ts) is not in the guide',
        '✗ src: export "injected" (answers.ts) is not in the guide',
      ]);
    });

    it('counts only the folder section of the file, not another one', () => {
      expect(
        problems(
          { '.': 'Root.', a: 'Nothing.', b: '`helper`' },
          { 'a/helper.ts': 'export const helper = 1;', 'b/README.md': '' },
        ),
      ).toEqual(['✗ a: export "helper" (helper.ts) is not in the guide']);
    });

    it('needs the whole name, not a longer word that contains it', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`Options` and `myVote` and `voteDay`' },
          { 'src/a.ts': 'export type Option = string;\nexport const vote = 1;' },
        ),
      ).toEqual([
        '✗ src: export "Option" (a.ts) is not in the guide',
        '✗ src: export "vote" (a.ts) is not in the guide',
      ]);
    });

    it('accepts a name with a dollar sign', () => {
      expect(
        problems({ '.': 'Root.', src: '`$state`' }, { 'src/a.ts': 'export const $state = 1;' }),
      ).toEqual([]);
    });

    it('skips re-exports, default exports, test files and non-TypeScript files', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/index.ts': [
              "export * from './vote.ts';",
              "export * as votes from './vote.ts';",
              "export { a, b } from './vote.ts';",
              'const a = 1;',
              "export type { C } from './vote.ts';",
              "export import external = require('./legacy');",
              'export const marker = 1;',
            ].join('\n'),
            'src/settings.ts': 'export default defineConfig({});',
            'src/run.ts': 'export default function () {}',
            'src/panel.ts': 'export default class {}',
            'src/config.ts': 'class Config {\n  static load() {}\n}\nexport = Config;',
            'src/vote.test.ts': 'export const fixture = 1;',
            'src/vote-page.spec.ts': 'export class Harness {}',
            'src/types.d.ts': 'export interface Ambient {}',
            'src/config.mjs': 'export const config = 1;',
            'src/script.js': 'export function run() {}',
          },
        ),
      ).toEqual(['✗ src: export "marker" (index.ts) is not in the guide']);
    });

    it('reads only the TypeScript sources it checks', () => {
      const read = (path: string) => {
        if (path !== 'src/a.ts') throw new Error(`read ${path}`);
        return 'export const a = 1;';
      };
      expect(
        guideProblems(
          guide({ '.': 'Root.', src: '`a`' }),
          ['src/a.ts', 'src/a.test.ts', 'src/logo.png', 'src/types.d.ts'],
          read,
        ),
      ).toEqual([]);
    });

    it('reads nothing from the disk', () => {
      const disk = (['fileExists', 'readFile', 'directoryExists', 'getDirectories'] as const).map(
        (method) => vi.spyOn(ts.sys, method),
      );
      problems(
        { '.': 'Root.', src: '`c`' },
        {
          'src/a.ts': [
            "import { a } from '@qando/domain';",
            "import b from './b.ts';",
            'export const c = 1;',
          ].join('\n'),
        },
      );
      for (const spy of disk) expect(spy).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it('does not look for an export in a section that is missing', () => {
      expect(problems({ '.': 'Root.' }, { 'src/a.ts': 'export const a = 1;' })).toEqual([
        '✗ src: the folder has no section in the guide',
      ]);
    });

    it('needs the export at the start of a line, not inside a comment or a string', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing.' },
          { 'src/a.ts': "// see export const old = 1;\nconst text = 'export class Fake {}';" },
        ),
      ).toEqual([]);
    });

    it('checks every name of an export that declares several', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`first`' },
          { 'src/a.ts': 'export const first = 1,\n  second = 2;' },
        ),
      ).toEqual(['✗ src: export "second" (a.ts) is not in the guide']);
    });

    it('ignores exports written inside block comments and template literals', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing.' },
          {
            'src/a.ts': [
              '/*',
              'export const example = 1;',
              '*/',
              'const doc = `',
              'export function shown() {}',
              '`;',
            ].join('\n'),
          },
        ),
      ).toEqual([]);
    });

    it('reads the names a list exports of the file, under the names they are exported with', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/a.ts': [
              'export { first, second as renamed };',
              'export type { Third };',
              'export { type Third as Other };',
              'const first = 1;',
              'function second() {}',
              'interface Third {}',
            ].join('\n'),
          },
        ),
      ).toEqual([
        '✗ src: export "first" (a.ts) is not in the guide',
        '✗ src: export "renamed" (a.ts) is not in the guide',
        '✗ src: export "Third" (a.ts) is not in the guide',
        '✗ src: export "Other" (a.ts) is not in the guide',
      ]);
    });

    it('leaves out what a list exports from another module, and a list that gives the default', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/a.ts': [
              "import { imported, other as aliased } from './b.ts';",
              "import * as all from './b.ts';",
              "import fallback from './b.ts';",
              "import type { Kind } from './b.ts';",
              "import legacy = require('./c');",
              'const own = 1;',
              'export { imported, aliased, all, fallback, Kind, legacy };',
              'export { own as default };',
              'export import Status = all.Status;',
              'import Chained = all;',
              'import Deep = Chained.Kind;',
              'export { Deep };',
            ].join('\n'),
          },
        ),
      ).toEqual([]);
    });

    it('asks to rename a name that is not an identifier, which the guide cannot name', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`save-vote`, `two words`, `429` and `abc`.' },
          {
            'src/a.ts': [
              'const step = 1;',
              "export { step as 'save-vote', step as 'two\\nwords', step as '', step as '429' };",
              "export { step as 'abc' };",
              'class Panel {',
              '  readonly id = input(0);',
              '}',
              "export { Panel as 'vote-panel' };",
            ].join('\n'),
            'src/b.ts': "const step = 1;\nexport { step as 'export=' };",
            'src/c.ts': "export { value as 'export=' } from './other.ts';",
            'src/d.ts': "import { value } from './other.ts';\nexport { value as 'export=' };",
            'src/e.ts':
              "const step = 1;\nexport { step as 'export=' };\nexport const alongside = 2;",
          },
        ),
      ).toEqual(
        [
          'export "save-vote" (a.ts)',
          'export "two\\nwords" (a.ts)',
          'export "" (a.ts)',
          'export "429" (a.ts)',
          'export "vote-panel" (a.ts)',
          'export "export=" (b.ts)',
          'export "export=" (e.ts)',
        ]
          .map((name) => `✗ src: ${name} is not an identifier, so the guide cannot name it`)
          .concat('✗ src: export "alongside" (e.ts) is not in the guide'),
      );
    });

    it('reads a declaration of the file that shares its name with a re-export', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/a.ts': [
              "export { Choice } from './value.ts';",
              'export interface Choice {',
              '  id: string;',
              '}',
            ].join('\n'),
          },
        ),
      ).toEqual(['✗ src: export "Choice" (a.ts) is not in the guide']);
    });

    it('reads what a file adds to its own module, not to another one', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`marker`' },
          {
            'src/m.ts': [
              'export const marker = 1;',
              "declare module './m.js' {",
              '  interface Local {',
              '    id: string;',
              '  }',
              '}',
              "declare module './other.js' {",
              '  interface Elsewhere {}',
              '}',
            ].join('\n'),
          },
        ),
      ).toEqual(['✗ src: export "Local" (m.ts) is not in the guide']);
    });

    it('reads a name declared inside a block that a list exports', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          { 'src/a.ts': 'if (enabled) {\n  var flag = true;\n}\nexport { flag };' },
        ),
      ).toEqual(['✗ src: export "flag" (a.ts) is not in the guide']);
    });

    it('reads every name a destructured export binds', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/a.ts': [
              'export const { a, b: renamed, c = 1, ...rest } = pair;',
              'export const [d, , [e], { f }] = list;',
            ].join('\n'),
          },
        ),
      ).toEqual(
        ['a', 'renamed', 'c', 'rest', 'd', 'e', 'f'].map(
          (name) => `✗ src: export "${name}" (a.ts) is not in the guide`,
        ),
      );
    });

    it('reads an exported namespace and an exported alias, but not what is inside them', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/a.ts': [
              'export namespace Shapes {',
              '  export const side = 1;',
              '}',
              'export declare namespace Ambient.Inner {',
              '  const depth: number;',
              '}',
              'export import Side = Shapes.side;',
              "export declare module './augmented' {}",
              'namespace Local {}',
              'import Alias = Local;',
              'export { Local, Alias };',
            ].join('\n'),
          },
        ),
      ).toEqual(
        ['Shapes', 'Ambient', 'Side', 'Local', 'Alias'].map(
          (name) => `✗ src: export "${name}" (a.ts) is not in the guide`,
        ),
      );
    });

    it('reports once a name the file declares several times, where it is first declared', () => {
      expect(
        problems(
          { '.': 'Root.', src: 'Nothing named here.' },
          {
            'src/a.ts': [
              'export function pick(value: string): string;',
              'export function pick(value: number): number;',
              'export function pick(value: unknown) { return value; }',
              'export interface Pane {}',
              'export const between = 1;',
              'export class Pane {',
              '  readonly open = input(false);',
              '}',
            ].join('\n'),
          },
        ),
      ).toEqual([
        '✗ src: export "pick" (a.ts) is not in the guide',
        '✗ src: export "Pane" (a.ts) is not in the guide',
        '✗ src: export "between" (a.ts) is not in the guide',
        '✗ src: component "Pane" (a.ts) has no row in the guide',
      ]);
    });

    it('needs the whole name when the letter beside it is not English', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`votó` and `éxito`' },
          { 'src/a.ts': 'export const vot = 1;\nexport const xito = 2;' },
        ),
      ).toEqual([
        '✗ src: export "vot" (a.ts) is not in the guide',
        '✗ src: export "xito" (a.ts) is not in the guide',
      ]);
    });

    it('reads files from the root folder as the "." section', () => {
      expect(problems({ '.': 'Nothing.' }, { 'setup.ts': 'export const setup = 1;' })).toEqual([
        '✗ .: export "setup" (setup.ts) is not in the guide',
      ]);
    });
  });

  describe('component inputs and outputs', () => {
    const votePage = [
      "@Component({ selector: 'app-vote-page' })",
      'export class VotePage {',
      '  readonly eventId = input.required<string>();',
      '  readonly name = model<string>();',
      '  protected readonly choose = output<void>();',
      '  readonly sending = input(false);',
      '  readonly options = input.required<readonly Option[]>();',
      '  private readonly other = signal(0);',
      '}',
    ].join('\n');

    it('finds nothing when the row names every input, output and model', () => {
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              '| Component | Inputs → outputs | What |',
              '| --- | --- | --- |',
              '| **`VotePage`** (`vote-page.*`) | `eventId`, `name` (two-way), `sending`, `options` → `choose` | The page. |',
            ].join('\n'),
          },
          { 'src/vote-page.ts': votePage },
        ),
      ).toEqual([]);
    });

    it('reports each input, output or model its row does not name', () => {
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              '`eventId` is told elsewhere.',
              '',
              '| Component | Inputs → outputs | What |',
              '| --- | --- | --- |',
              '| **`VotePage`** (`vote-page.*`) | `sending` | The page. |',
            ].join('\n'),
          },
          { 'src/vote-page.ts': votePage },
        ),
      ).toEqual([
        '✗ src: input "eventId" of VotePage (vote-page.ts) is not in its row',
        '✗ src: model "name" of VotePage (vote-page.ts) is not in its row',
        '✗ src: output "choose" of VotePage (vote-page.ts) is not in its row',
        '✗ src: input "options" of VotePage (vote-page.ts) is not in its row',
      ]);
    });

    it('reports a component with inputs or outputs but no row of its own', () => {
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              '`VotePage` with `eventId`, `name`, `choose`, `sending`, `options`.',
              '',
              '- **`VotePage`**: `eventId`, `name`, `choose`, `sending`, `options`.',
              '',
              '| Component | Inputs → outputs |',
              '| --- | --- |',
              '| `VotePage` | `eventId`, `name`, `choose`, `sending`, `options` |',
            ].join('\n'),
          },
          { 'src/vote-page.ts': votePage },
        ),
      ).toEqual(['✗ src: component "VotePage" (vote-page.ts) has no row in the guide']);
    });

    it('gives each class of a file its own inputs', () => {
      const file = [
        'export class StepStack {',
        '  readonly current = model(0);',
        '}',
        '',
        '@Directive({ selector: "ng-template[appStep]" })',
        'export class Step {',
        '  readonly appStep = input.required<string>();',
        '  readonly accent = input<StepAccent>("slate");',
        '}',
      ].join('\n');
      expect(
        problems(
          {
            '.': 'Root.',
            src: [
              '| Component | Inputs | What |',
              '| --- | --- | --- |',
              '| **`StepStack`** | `current`, `appStep` | Steps. |',
              '| **`Step`** directive | `accent` | One step. |',
            ].join('\n'),
          },
          { 'src/step-stack.ts': file },
        ),
      ).toEqual(['✗ src: input "appStep" of Step (step-stack.ts) is not in its row']);
    });

    it('does not give the inputs of a later private class to the exported one', () => {
      const file = [
        'export class Shell {}',
        'class Inner {',
        '  readonly hidden = input(0);',
        '}',
      ].join('\n');
      expect(problems({ '.': 'Root.', src: '`Shell`' }, { 'src/shell.ts': file })).toEqual([]);
    });

    it('recognises members whatever their types', () => {
      const file = [
        'export class Example {',
        '  readonly format = input.required<(value: string) => string>();',
        '  readonly callback = input<() => void>();',
        '  readonly changed: OutputEmitterRef<void> = output<void>();',
        '  readonly value = model.required<Map<string, readonly number[]>>();',
        '  readonly other = computed(() => input(1));',
        '}',
      ].join('\n');
      expect(
        problems({ '.': 'Root.', src: row('| **`Example`** | — | It. |') }, { 'src/e.ts': file }),
      ).toEqual([
        '✗ src: input "format" of Example (e.ts) is not in its row',
        '✗ src: input "callback" of Example (e.ts) is not in its row',
        '✗ src: output "changed" of Example (e.ts) is not in its row',
        '✗ src: model "value" of Example (e.ts) is not in its row',
      ]);
    });

    it('reads the inputs of a class a list exports, under the name it is exported with', () => {
      const file = [
        'export { VotePanel as VoteBox };',
        'class VotePanel {',
        '  readonly eventId = input.required<string>();',
        '}',
        'class Hidden {',
        '  readonly secret = input(0);',
        '}',
      ].join('\n');
      expect(
        problems(
          { '.': 'Root.', src: row('| **`VoteBox`** | — | The box. |') },
          { 'src/box.ts': file },
        ),
      ).toEqual(['✗ src: input "eventId" of VoteBox (box.ts) is not in its row']);
    });

    it('reads the inputs of a class an alias exports, under the alias', () => {
      const file = [
        'namespace Panels {',
        '  export class Panel {',
        '    readonly eventId = input.required<string>();',
        '  }',
        '}',
        'export import Box = Panels.Panel;',
      ].join('\n');
      expect(
        problems(
          { '.': 'Root.', src: row('| **`Box`** | — | The box. |') },
          { 'src/box.ts': file },
        ),
      ).toEqual(['✗ src: input "eventId" of Box (box.ts) is not in its row']);
    });

    it('needs no row for a class exported only as a type', () => {
      const file = [
        'class Panel {',
        '  readonly eventId = input.required<string>();',
        '}',
        'export type { Panel as PanelRef };',
        'export { type Panel as PanelType };',
      ].join('\n');
      expect(
        problems({ '.': 'Root.', src: '`PanelRef` and `PanelType`' }, { 'src/panel.ts': file }),
      ).toEqual([]);
    });

    it('needs no row for a class without inputs or outputs', () => {
      expect(
        problems(
          { '.': 'Root.', src: '`Toaster` shows messages.' },
          { 'src/toast.ts': 'export class Toaster {\n  show(message: string) {}\n}' },
        ),
      ).toEqual([]);
    });
  });
});
