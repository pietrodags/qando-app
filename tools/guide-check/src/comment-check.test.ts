import { describe, expect, it } from 'vitest';

import { commentProblems } from './comment-check.ts';

const OTHER = "(another program's name goes without backticks)";
const notInCode = (name: string) => `\`${name}\` is not in the code; name it as it is now ${OTHER}`;
const partNotInCode = (span: string, part: string) =>
  `\`${span}\` names \`${part}\`, which is not in the code; name it as it is now ${OTHER}`;
const noFile = (name: string) =>
  `\`${name}\` is not a file of this repository; name the file as it is now (one another program writes goes without backticks)`;
const history = (quoted: string) =>
  `tells who decided or when (\`${quoted}\`); git and the issues keep that`;
const issue = (quoted: string) => `${history(quoted)}; a colour goes in backticks`;
const unpaired = (what: string) =>
  `${what} with no pair: the check cannot tell names and quotes from the prose around it; pair it or write it otherwise`;
const long = (width: number) => `a line of ${String(width)} columns, over 100; wrap the comment`;

function problems(files: Record<string, string | undefined>): string[] {
  return commentProblems(Object.keys(files), (path) => files[path]);
}

/** A comment line of exactly `width` columns, made of words. */
function line(width: number, start = '// '): string {
  const words = 'word '.repeat(width).slice(0, width - start.length - 1);
  return `${start}${words}.`;
}

describe('commentProblems', () => {
  it('finds nothing without files', () => {
    expect(commentProblems([], () => '')).toEqual([]);
  });

  describe('names in backticks', () => {
    it('accepts a name used or declared in the code of any file', () => {
      expect(
        problems({
          'apps/web/a.ts':
            '// Calls `saveVote` and then `toISOString` on `Date`.\nexport const a = 1;\n',
          'packages/b.ts': 'export function saveVote() {\n  return new Date().toISOString();\n}\n',
        }),
      ).toEqual([]);
    });

    it('reports a name that is only in comments, with its line', () => {
      expect(
        problems({
          'a.ts':
            'export const a = 1;\n/**\n * Read by `saveVote`,\n * and by `saveVote` too.\n */\n',
          'b.ts': '// saveVote\n/* saveVote */\nexport const b = 1;\n',
          'c.html': '<!-- saveVote --><p></p>\n',
          'd.scss': '// saveVote\na { color: red; }\n',
        }),
      ).toEqual([`a.ts:3: ${notInCode('saveVote')}`, `a.ts:4: ${notInCode('saveVote')}`]);
    });

    it('takes a name as a whole word of the code', () => {
      expect(
        problems({
          'a.ts':
            '// `save`, `Vote`, `saveVot`, `$tablet`, `_id`, `total` and `before`.\n' +
            'const saveVote = $tablet + _id - total-1;\n' +
            'before/* apart */after;\n',
        }),
      ).toEqual([
        `a.ts:1: ${notInCode('save')}`,
        `a.ts:1: ${notInCode('Vote')}`,
        `a.ts:1: ${notInCode('saveVot')}`,
      ]);
    });

    it('finds a name in strings, templates, styles and every text file but the documentation and the lock file', () => {
      const named = (name: string) => `// \`${name}\`\n`;
      expect(
        problems({
          'a.ts': ['inString', 'inTemplate', 'inStyle', 'engines', 'onlyInGuide', 'onlyInLock']
            .map(named)
            .join(''),
          'b.ts': "const b = 'inString';\n",
          'c.html': '<p (click)="inTemplate()"></p>\n',
          'd.scss': '@include inStyle;\n',
          'package.json': '{ "engines": { "node": ">=24" } }\n',
          'docs/guide.md': 'onlyInGuide\n',
          'package-lock.json': '{ "onlyInLock": 1 }\n',
          'apps/web/package-lock.json': '{ "onlyInLock": 1 }\n',
        }),
      ).toEqual([`a.ts:5: ${notInCode('onlyInGuide')}`, `a.ts:6: ${notInCode('onlyInLock')}`]);
    });

    it('reads no documentation or lock file, and no file whose text is missing', () => {
      const read = (path: string): string | undefined => {
        if (path.endsWith('.md') || path.endsWith('package-lock.json')) {
          throw new Error(`read ${path}`);
        }
        return path === 'logo.png' ? undefined : '// `logo`\nconst logo = 1;\n';
      };

      expect(commentProblems(['a.ts', 'README.md', 'package-lock.json', 'logo.png'], read)).toEqual(
        [],
      );
    });

    it('checks every part of a member chain or a call, not its arguments, written with no space', () => {
      expect(
        problems({
          'a.ts': [
            '// `LongPress.holding`, `time.toISOString()`, `vote.save(gone)`, `power1.out`, `gone()`,',
            '// `missing.save(arg)`.',
            'class LongPress { holding = true; }',
            'const time = new Date(); time.toISOString(); vote.save(1);',
          ].join('\n'),
        }),
      ).toEqual([
        `a.ts:1: ${partNotInCode('power1.out', 'power1')}`,
        `a.ts:1: ${partNotInCode('power1.out', 'out')}`,
        `a.ts:1: ${partNotInCode('gone()', 'gone')}`,
        `a.ts:2: ${partNotInCode('missing.save(arg)', 'missing')}`,
      ]);
    });

    it('checks a class selector, a custom property, a Sass variable and a word in kebab case as whole words', () => {
      expect(
        problems({
          'a.scss': [
            '// `.retry`, `.failure`, `--q-text`, `$tablet`, `room-for-back`, `no-store`, `gone-for-good`.',
            '.retry-button { color: var(--q-text-strong); }',
            '.failure { margin: $tablet-wide; }',
          ].join('\n'),
          'b.html': '<p class="room-for-back"></p>\n',
        }),
      ).toEqual([
        `a.scss:1: ${notInCode('.retry')}`,
        `a.scss:1: ${notInCode('--q-text')}`,
        `a.scss:1: ${notInCode('$tablet')}`,
        `a.scss:1: ${notInCode('no-store')}`,
        `a.scss:1: ${notInCode('gone-for-good')}`,
      ]);
    });

    it('checks each part of a compound selector or a Sass module member, as whole words with hyphens', () => {
      expect(
        problems({
          'a.scss': [
            '// `.notice.warn`, `.notice.gone`, `.room.back`, `.spec.ts`, `controls.fold-arrow`,',
            '// `controls.$least-target`, `controls.$least`, `controls.gone-for-good`.',
            '.notice { &.warn { color: red; } }',
            '.room-back { width: #{controls.$least-target}; @include controls.fold-arrow; }',
          ].join('\n'),
          'b.ts': "export const specs = '**/*.spec.ts';\n",
        }),
      ).toEqual([
        `a.scss:1: ${partNotInCode('.notice.gone', 'gone')}`,
        `a.scss:1: ${partNotInCode('.room.back', 'room')}`,
        `a.scss:1: ${partNotInCode('.room.back', 'back')}`,
        `a.scss:2: ${partNotInCode('controls.$least', '$least')}`,
        `a.scss:2: ${partNotInCode('controls.gone-for-good', 'gone-for-good')}`,
      ]);
    });

    it('leaves alone what is not a name: literals, formats, values (a function of CSS), snippets, wildcards and routes', () => {
      expect(
        problems({
          'a.ts': [
            "// `401`, `-1`, `''`, `4xx`, `YYYY-MM-DD`, `HH:MM:SS`, `1px`, `100%`, `x as unknown as T`,",
            '// `--q-on-*`, `/api/public/events/:id`, `https://a.example/b`, `<dialog>`, `aria-label="x"`,',
            '// `@if`, `**`, `src/db`, `npm run check`, `Europe/Madrid`, `<file>.map`, `.done > span`,',
            '// `node gone.ts`,',
            '// `X-Request-id`,',
            '// `rgb(r, g, b)`, `oklch(0.9 0.1 200 / 0)`.',
            'export const a = 1;',
          ].join('\n'),
        }),
      ).toEqual([]);
    });

    it('accepts a file of the repository, named by its whole name or the end of its path', () => {
      expect(
        problems({
          'apps/web/src/styles/wizard-finish.scss':
            '// `wizard-finish.scss`, `src/styles/wizard-finish.scss`.\n',
          'apps/web/src/favicon.ico': undefined,
          'apps/web/a.ts':
            '// `favicon.ico`, `apps/web/a.ts`, `docs/notes.md`.\nexport const a = 1;\n',
          'docs/notes.md': '# Notes\n',
        }),
      ).toEqual([]);
    });

    it('accepts a path of the repository whatever its shape, and checks one under a folder with a dot as a file', () => {
      expect(
        problems({
          '.prettierrc': '{}\n',
          '.prettierignore': undefined,
          LICENSE: undefined,
          '.github/workflows/ci.yml': undefined,
          'a.ts': [
            '// `.prettierrc`, `.prettierignore`, `LICENSE`, `LICENSE:3`, `.github/workflows/ci.yml`,',
            '// `workflows/ci.yml`, `.github/workflows/gone.yml`, `.gone/a.ts`.',
            'export const a = 1;',
          ].join('\n'),
        }),
      ).toEqual([
        `a.ts:2: ${noFile('.github/workflows/gone.yml')}`,
        `a.ts:2: ${noFile('.gone/a.ts')}`,
      ]);
    });

    it("accepts a path relative to the comment's file, and reports one that leads to no file", () => {
      expect(
        problems({
          'tools/check/src/a.ts':
            '// `./b.ts`, `../src/b.ts:3`, `./gone.ts`, `../b.ts`, `../../../b.ts`.\nexport const a = 1;\n',
          'tools/check/src/b.ts': 'export const b = 1;\n',
        }),
      ).toEqual([
        `tools/check/src/a.ts:1: ${noFile('./gone.ts')}`,
        `tools/check/src/a.ts:1: ${noFile('../b.ts')}`,
        `tools/check/src/a.ts:1: ${noFile('../../../b.ts')}`,
      ]);
    });

    it('reports a file name that is no file of the repository, or not the end of a path', () => {
      expect(
        problems({
          'apps/web/wizard-finish.scss': '// `finish.scss`, `web/finish.scss`, `mutation.json`.\n',
          'apps/web/a.json': '{}\n',
        }),
      ).toEqual([
        `apps/web/wizard-finish.scss:1: ${noFile('finish.scss')}`,
        `apps/web/wizard-finish.scss:1: ${noFile('web/finish.scss')}`,
        `apps/web/wizard-finish.scss:1: ${noFile('mutation.json')}`,
      ]);
    });

    it('checks a file named with a line, a range of lines or a line and column as the file', () => {
      expect(
        problems({
          'apps/web/a.ts':
            '// `a.ts:12`, `web/a.ts:3-5`, `a.ts:12:5`, `gone.ts:17`, `left.ts:3-15`, `out.ts:12:15`.\nexport const a = 1;\n',
        }),
      ).toEqual([
        `apps/web/a.ts:1: ${noFile('gone.ts')}`,
        `apps/web/a.ts:1: ${noFile('left.ts')}`,
        `apps/web/a.ts:1: ${noFile('out.ts')}`,
      ]);
    });

    it('takes a dotted name with an extension of the repository for a member chain when a script reads it, never a string', () => {
      expect(
        problems({
          'a.ts': [
            '// `express.json`, `response.json`, `Response.json`, `body.json`, `head.json`, `gone.json`,',
            '// `sponse.json`, `res.json`, `result.json`, `mutation.json` and `data.json`.',
            'app.use(express.json());',
            'this.response.json();',
            'Response',
            '  .json();',
            'reply?.body.json();',
            'head!.json();',
            'res.jsonify();',
            'fetch().result.json();',
            "read('out/mutation.json');",
          ].join('\n'),
          'package.json': '{}',
          'b.scss': 'a { background: url(data.json); }\n',
        }),
      ).toEqual([
        `a.ts:1: ${noFile('gone.json')}`,
        `a.ts:2: ${noFile('sponse.json')}`,
        `a.ts:2: ${noFile('res.json')}`,
        `a.ts:2: ${noFile('mutation.json')}`,
        `a.ts:2: ${noFile('data.json')}`,
      ]);
    });

    it('takes a dotted name as a file only by an extension of the repository', () => {
      expect(
        problems({
          'a.ts': '// `animate.leave` and `config.yaml`.\nanimate.leave();\n',
        }),
      ).toEqual([
        `a.ts:1: ${partNotInCode('config.yaml', 'config')}`,
        `a.ts:1: ${partNotInCode('config.yaml', 'yaml')}`,
      ]);
    });

    it('checks a name in backticks inside quotes, and takes a lone backtick there for a quoted one', () => {
      expect(
        problems({
          'a.ts': '// Splits at "`" then calls `missingName`.\nexport const a = 1;\n',
          'b.ts':
            '// First line.\n// A "quoted `gone` name" and “`”, `alsoGone`.\nexport const b = 1;\n',
        }),
      ).toEqual([
        `a.ts:1: ${notInCode('missingName')}`,
        `b.ts:2: ${notInCode('gone')}`,
        `b.ts:2: ${notInCode('alsoGone')}`,
      ]);
    });

    it('pairs the backticks across the lines of a comment, a span that holds a line ending being no name', () => {
      expect(
        problems({
          'a.ts': '/**\n * The `first\n * second` and `gone`.\n */\nexport const a = 1;\n',
        }),
      ).toEqual([`a.ts:3: ${notInCode('gone')}`]);
    });
  });

  describe('where the comments are', () => {
    it('reads the comments of a script, beside code, inside empty blocks and at its end', () => {
      expect(
        problems({
          'a.mjs': [
            'export const a = 1; // `one`',
            'function b() {',
            '  // `two`',
            '}',
            'const c = `${a} // not a comment`;',
            "const d = '/* not a comment */';",
            'const e = /\\/\\/ not a comment/;',
            '/* `three` */',
          ].join('\n'),
        }),
      ).toEqual([
        `a.mjs:1: ${notInCode('one')}`,
        `a.mjs:3: ${notInCode('two')}`,
        `a.mjs:8: ${notInCode('three')}`,
      ]);
    });

    it('reads a JSDoc once, whatever it holds', () => {
      expect(
        problems({
          'a.ts': [
            '/**',
            ' * Calls `gone` as https://a.example/x says, and {@link f}.',
            ' * @param value `gone` again // and /* not */ another comment',
            ' */',
            'export function f(value: number) {',
            '  return value;',
            '}',
            '/** `gone` at the end */',
          ].join('\n'),
        }),
      ).toEqual([
        `a.ts:2: ${notInCode('gone')}`,
        `a.ts:3: ${notInCode('gone')}`,
        `a.ts:8: ${notInCode('gone')}`,
      ]);
      expect(
        problems({
          'b.ts': [
            '/** @returns // `one` */',
            'export function f() { return 1; }',
            '/** {@link f} // `two` */',
            'export const g = 1;',
            '/**',
            ' * @see // `three`',
            ' * @param x - // `four`',
            ' */',
            'export function h(x: number) { return x; }',
          ].join('\n'),
        }),
      ).toEqual([
        `b.ts:1: ${notInCode('one')}`,
        `b.ts:3: ${notInCode('two')}`,
        `b.ts:6: ${notInCode('three')}`,
        `b.ts:7: ${notInCode('four')}`,
      ]);
    });

    it('reads a comment beside code and the one under it as one, after the code', () => {
      expect(
        problems({
          'a.ts': 'call(); // Kept (since\n// 2026-11-28).\n// `gone`\ncall();\n',
        }),
      ).toEqual([`a.ts:1: ${history('(since 2026-11-28)')}`, `a.ts:3: ${notInCode('gone')}`]);
    });

    it('reads apart the comments that a blank line or code separates', () => {
      expect(
        problems({
          'a.ts': '// (since\n\n// 2026-11-28)\nexport const a = 1;\n',
          'b.ts': '// (since\ncall();/* 2026-11-28) */\n',
          'c.ts': '/* (since */call();\n// 2026-11-28)\n',
          'd.ts': '/* (since */ /* 2026-11-28) */\n',
        }),
      ).toEqual([]);
    });

    it("reads the HTML comments of a component's inline template however it is written, which are no code", () => {
      expect(
        problems({
          'a.ts': [
            "@Component({ selector: 'app-a', template: `<!-- \\`gone\\` --><p></p>` })",
            'export class A {}',
            'const html = `<!-- \\`kept\\` -->`;',
            "@Component({ selector: 'app-b', template: '<!-- `quoted` -->' })",
            'export class B {}',
            "@Component({ selector: 'app-c', styles: '<!-- `notTemplate` -->' })",
            'export class C {}',
            "configure({ template: '<!-- `notDecorator` -->' });",
            "@Other({ template: '<!-- `notComponent` -->' })",
            'export class D {}',
            "const e = { template: '<!-- `notCall` -->' };",
            "@Component({ selector: 'app-f', template: `<!-- \\`substituted\\` -->${tail}` })",
            'export class F {}',
            "@Component({ selector: 'app-g', template: '<!-- `joined` -->' + tail })",
            'export class G {}',
          ].join('\n'),
          'b.ts': '// `gone`\nexport const b = 1;\n',
        }),
      ).toEqual([
        `a.ts:1: ${notInCode('gone')}`,
        `a.ts:4: ${notInCode('quoted')}`,
        `a.ts:12: ${notInCode('substituted')}`,
        `a.ts:14: ${notInCode('joined')}`,
        `b.ts:1: ${notInCode('gone')}`,
      ]);
    });

    it('reads the comments of a stylesheet, not what only looks like one in a string or an address', () => {
      expect(
        problems({
          'a.scss': [
            "a { content: '// `notOne`'; background: url(https://a.example/x.png); } .kept { color: red; }",
            '/* `two`',
            '   `three` */ .kept-too { color: red; }',
            'b { color: red; } // `four`',
            'c { content: "\\" // `notFive`"; background: url( https://a.example/y.png ); } .kept-last {}',
            "d { background: url(  https://a.example/z.png); content: '`notSeven`'; }",
            "e { background: url(\n    https://a.example/z.png); content: '`notEight`'; }",
            '',
            '// `.kept`, `.kept-too`, `.kept-last`',
          ].join('\n'),
          'b.css': '/* `five` */\n/*/ `six` */\n',
          'c.scss': "a { content: 'open // `notSix`\n",
        }),
      ).toEqual([
        `a.scss:2: ${notInCode('two')}`,
        `a.scss:3: ${notInCode('three')}`,
        `a.scss:4: ${notInCode('four')}`,
        `b.css:1: ${notInCode('five')}`,
        `b.css:2: ${notInCode('six')}`,
      ]);
    });

    it('reads the comments of a template', () => {
      expect(problems({ 'a.html': '<p>`notOne`</p>\n<!--\n  `two`\n-->\n' })).toEqual([
        `a.html:3: ${notInCode('two')}`,
      ]);
    });

    it('reads no comment of any other kind of file', () => {
      expect(
        problems({
          '.github/workflows/ci.yml': '# `inYaml`\non: push\n',
          'apps/api/drizzle/0001.sql': '-- `inSql`\nSELECT 1;\n',
          'e2e/features/a.feature': '# `inFeature`\nFeature: A\n',
          'apps/web/main.js.map': '// `inMap`\n',
          'notes.scss.txt': '// `inText`\n',
          'logo.svg': '<svg><!-- `inPicture` --></svg>\n',
        }),
      ).toEqual([]);
    });
  });

  describe('history', () => {
    it('reports a date between brackets in the prose', () => {
      expect(
        problems({
          'a.ts': [
            '// Kept apart (since',
            '// 2026-11-28, by the',
            '// owner).',
            'export const a = 1;',
            '// Kept apart (owner, 2026-11-28).',
          ].join('\n'),
          'b.ts':
            '// After `a rather long snippet with spaces` and "a quote",\n// (decided 2026-11-28).\n',
        }),
      ).toEqual([
        `a.ts:1: ${history('(since 2026-11-28, by the owner)')}`,
        `a.ts:5: ${history('(owner, 2026-11-28)')}`,
        `b.ts:2: ${history('(decided 2026-11-28)')}`,
      ]);
    });

    it('reports once the innermost brackets around a date, whatever pairs they hold', () => {
      expect(
        problems({
          'a.ts': [
            '// Kept (owner, 2026-11-28 (second reading)) and (see (the reading) 2026-11-29).',
            '// 1) Kept (see the reading (2026-11-30) again) and (2026-12-01, 2026-12-02).',
            '// (A bracket left open (since 2026-12-03).',
            'export const a = 1;',
          ].join('\n'),
        }),
      ).toEqual([
        `a.ts:1: ${history('(owner, 2026-11-28 (second reading))')}`,
        `a.ts:1: ${history('(see (the reading) 2026-11-29)')}`,
        `a.ts:2: ${history('(2026-11-30)')}`,
        `a.ts:2: ${history('(2026-12-01, 2026-12-02)')}`,
        `a.ts:3: ${history('(since 2026-12-03)')}`,
      ]);
    });

    it('takes a date in backticks or quotes, or outside brackets, for an example', () => {
      expect(
        problems({
          'a.ts': [
            '// An ISO date (`2026-07-01`) is read as UTC: "(2026-07-01)" and “(2026-07-01)” too.',
            '// In Madrid the night of 2026-10-25 has 25 hours; the 2026-07-28 revision answers.',
            '// Between (one) 2026-10-25 (and another), or after one left open (from 2026-10-25.',
            'export const a = 1;',
          ].join('\n'),
        }),
      ).toEqual([]);
    });

    it('reports the owner followed by a verb of deciding', () => {
      expect(
        problems({
          'a.ts': [
            '// The motion the owner approved, before it was ported.',
            '// As the owner decided; as the Owner chose; the owner has asked; the owner wanted;',
            '// the owner agreed; the owner preferred; the owner said.',
            "// The owner's session; the owner confirms it; its owners asked for nothing.",
            'export const a = 1;',
          ].join('\n'),
          'b.ts': [
            '// Kept as the owner',
            '// approved it.',
            'export const b = 1;',
            '/**',
            ' * As the owner has',
            ' * asked.',
            ' */',
            'export const c = 1;',
          ].join('\n'),
        }),
      ).toEqual([
        `a.ts:1: ${history('owner approved')}`,
        `a.ts:2: ${history('owner decided')}`,
        `a.ts:2: ${history('Owner chose')}`,
        `a.ts:2: ${history('owner has asked')}`,
        `a.ts:2: ${history('owner wanted')}`,
        `a.ts:3: ${history('owner agreed')}`,
        `a.ts:3: ${history('owner preferred')}`,
        `a.ts:3: ${history('owner said')}`,
        `b.ts:1: ${history('owner approved')}`,
        `b.ts:5: ${history('owner has asked')}`,
      ]);
    });

    it('reports an issue or pull request number, after a word too, any colour of digits outside backticks too, not a character reference', () => {
      expect(
        problems({
          'a.scss': [
            '// Fixed in #558 (see #12, owner/repo#34 and PR#56).',
            '// #853928 and #999 at 50 %, `#000`, #fff, #0a0a0a and &#123;.',
            'a { color: red; }',
          ].join('\n'),
        }),
      ).toEqual([
        `a.scss:1: ${issue('#558')}`,
        `a.scss:1: ${issue('#12')}`,
        `a.scss:1: ${issue('#34')}`,
        `a.scss:1: ${issue('#56')}`,
        `a.scss:2: ${issue('#853928')}`,
        `a.scss:2: ${issue('#999')}`,
      ]);
    });
  });

  it('reports a backtick or a quote with no pair, which would hide what follows from the check', () => {
    expect(
      problems({
        'a.ts': '// A 5" screen,\n// (owner, 2026-11-28) since #558.\nexport const a = 1;\n',
        'b.ts': '// The “x mark.\nexport const b = 1;\n',
        'c.ts': '// The x” mark.\nexport const c = 1;\n',
        'd.ts': '// A ` alone.\nexport const d = 1;\n',
        'e.ts': '// Paired: `"`, “c”, "two\n// lines".\nexport const e = 1;\n',
        'f.ts': '// `gone`, a 5" screen.\nexport const f = 1;\n',
      }),
    ).toEqual([
      `a.ts:1: ${unpaired('a double quote')}`,
      `a.ts:2: ${history('(owner, 2026-11-28)')}`,
      `a.ts:2: ${issue('#558')}`,
      `b.ts:1: ${unpaired('an opening quote')}`,
      `c.ts:1: ${unpaired('a closing quote')}`,
      `d.ts:1: ${unpaired('a backtick')}`,
      `f.ts:1: ${notInCode('gone')}`,
      `f.ts:1: ${unpaired('a double quote')}`,
    ]);
  });

  describe('long lines', () => {
    it('reports a comment line over 100 columns, whole or beside code', () => {
      const code = 'export const a = 1;';
      expect(
        problems({
          'a.ts': [
            line(100),
            line(101),
            `${code} ${line(101 - code.length - 1)}`,
            `${code} ${line(100 - code.length - 1)}`,
            `/**`,
            line(102, ' * '),
            ' */',
            `const tooLongForPrettier = '${'x'.repeat(100)}';`,
            'const a = 1;',
          ].join('\n'),
          'b.html': `<!-- ${'word '.repeat(20)}-->\n`,
        }),
      ).toEqual([
        `a.ts:2: ${long(101)}`,
        `a.ts:3: ${long(101)}`,
        `a.ts:6: ${long(102)}`,
        `b.html:1: ${long(108)}`,
      ]);
    });

    it('measures a line as the formatter does, a wide character taking two columns', () => {
      expect(problems({ 'a.html': `<!-- ${'word '.repeat(17)}ab︿ ﹀ -->\n` })).toEqual([
        `a.html:1: ${long(101)}`,
      ]);
    });

    it('leaves alone a comment line of one word, which cannot be wrapped', () => {
      const address = `https://a.example/${'x'.repeat(100)}`;
      expect(
        problems({
          'a.ts': [
            `// ${address}`,
            'export const a = 1;',
            `function b() {\n    // ${address}\n}`,
            `/**\n * First words.\n * ${address}\n * Last words.\n */`,
            `/* ${address} */`,
            `/// ${address}`,
            `/** ${address} */`,
            `/* ${address} **/`,
            `export const c = 1; // ${'y'.repeat(100)}`,
          ].join('\n'),
          'b.scss': `// ${address}\na { color: red; }\n/* ${address} */\n`,
          'c.html': `<!-- ${address} -->\n<p></p>\n`,
        }),
      ).toEqual([`a.ts:15: ${long(123)}`]);
    });

    it('reports once a line that two comments share', () => {
      expect(
        problems({ 'a.ts': `/* one */ export const a = 1; // ${'word '.repeat(20)}\n` }),
      ).toEqual([`a.ts:1: ${long(133)}`]);
    });
  });

  it('reads the comments of the paths whose text is no code, never taking their words for code', () => {
    const files: Record<string, string> = {
      'a.test.ts': "// `kept`, `gone` (owner decided).\nit('`gone`', () => kept);\n",
      'b.ts': '// `gone`.\nexport const kept = 1;\n',
    };

    expect(
      commentProblems(Object.keys(files), (path) => files[path], new Set(['a.test.ts'])),
    ).toEqual([
      `a.test.ts:1: ${notInCode('gone')}`,
      `a.test.ts:1: ${history('owner decided')}`,
      `b.ts:1: ${notInCode('gone')}`,
    ]);
  });

  it('lists the problems by file, then by line and place in the line', () => {
    expect(
      problems({
        'b.ts': `// (owner, 2026-11-28) \`gone\` ${'word '.repeat(20)}\n// \`gone\` too.\nexport const b = 1;\n`,
        'a.ts': '// `gone`\nexport const a = 1;\n',
      }),
    ).toEqual([
      `b.ts:1: ${history('(owner, 2026-11-28)')}`,
      `b.ts:1: ${notInCode('gone')}`,
      `b.ts:1: ${long(130)}`,
      `b.ts:2: ${notInCode('gone')}`,
      `a.ts:1: ${notInCode('gone')}`,
    ]);
  });
});
