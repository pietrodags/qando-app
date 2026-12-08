import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const GREEN = '\u001b[32m';
const RED = '\u001b[31m';
const RESET = '\u001b[39m';

const PASSED =
  'no comment names what the repository does not hold, tells history or runs over 100 columns.\n';
const NOT_IN_CODE =
  "is not in the code; name it as it is now (another program's name goes without backticks)\n";
const NOT_A_FILE =
  'is not a file of this repository; name the file as it is now (one another program writes goes without backticks)\n';

const command = join(dirname(fileURLToPath(import.meta.url)), 'comments-main.ts');

let root: string;

function write(path: string, contents: string | Uint8Array): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}

function git(...args: string[]): void {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
}

function check(env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, [command], {
    cwd: join(root, 'src'),
    encoding: 'utf8',
    env: { ...withoutColourSettings(process.env), ...env },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

function withoutColourSettings(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => name !== 'NO_COLOR' && name !== 'FORCE_COLOR'),
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'comments-check-'));
  git('init', '--quiet');
  write('.gitignore', 'ignored/\n');
  write('src/shown.ts', '// `shown` is drawn as `logo.png` says.\nexport const shown = 1;\n');
  write('logo.png', Buffer.from('\u0089PNG\u0000 inPicture \u0000', 'latin1'));
  write('gone/old.ts', 'export const old = 1;\n');
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--quiet',
    '--no-gpg-sign',
    '-m',
    'start',
  );
  // Deleted but not staged: git still lists it, the check must not count it.
  rmSync(join(root, 'gone'), { recursive: true });
  write('ignored/hidden.ts', '// `nowhere`\nexport const inIgnored = 1;\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('npm run check:comments', () => {
  it('passes when every comment holds to the rules, from any folder of the repository', () => {
    expect(check()).toEqual({ status: 0, output: `✓ ${PASSED}` });
  });

  it('fails and lists each problem with its place, new files not yet added included', () => {
    write(
      'src/shown.ts',
      '// `shown`, `old`, `old.ts`, `inPicture` and `inIgnored`.\nexport const shown = 1;\n',
    );
    write('fresh/new.scss', '// `.fresh` (owner, 2026-11-28).\n.fresh { color: red; }\n');

    const { status, output } = check();

    expect(status).toBe(1);
    expect(output).toBe(
      'fresh/new.scss:1: tells who decided or when (`(owner, 2026-11-28)`); git and the issues keep that\n' +
        `src/shown.ts:1: \`old\` ${NOT_IN_CODE}` +
        `src/shown.ts:1: \`old.ts\` ${NOT_A_FILE}` +
        `src/shown.ts:1: \`inPicture\` ${NOT_IN_CODE}` +
        `src/shown.ts:1: \`inIgnored\` ${NOT_IN_CODE}` +
        '\n5 problem(s) in the comments.\n',
    );
  });

  it("checks its own unit tests' comments but takes no word of theirs for code, as their strings hold names of every kind", () => {
    write(
      'tools/guide-check/src/comment-check.test.ts',
      "// `missing`\nconst named = 'onlyInTests';\n",
    );
    write('tools/guide-check/src/comments-main.test.ts', "const named = 'onlyInTests';\n");
    write('src/named.ts', '// `onlyInTests`, `comment-check.test.ts`\nexport const named = 1;\n');

    expect(check()).toEqual({
      status: 1,
      output:
        `src/named.ts:1: \`onlyInTests\` ${NOT_IN_CODE}` +
        `tools/guide-check/src/comment-check.test.ts:1: \`missing\` ${NOT_IN_CODE}` +
        '\n2 problem(s) in the comments.\n',
    });
  });

  it('colours the tick green and the count red in a terminal that shows colours', () => {
    expect(check({ FORCE_COLOR: '1' }).output).toBe(`${GREEN}✓${RESET} ${PASSED}`);

    write('fresh/new.ts', '// `nowhere`\n');
    const { output } = check({ FORCE_COLOR: '1' });

    expect(output).toContain(`fresh/new.ts:1: \`nowhere\` ${NOT_IN_CODE}`);
    expect(output).toContain(`${RED}1 problem(s)${RESET} in the comments.`);
  });
});
