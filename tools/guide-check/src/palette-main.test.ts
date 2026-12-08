import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const GREEN = '\u001b[32m';
const RED = '\u001b[31m';
const RESET = '\u001b[39m';

const PASSED = 'only _tokens.scss reads the palette.\n';
const READS =
  'a colour of the palette, which only _tokens.scss reads; read the token there that says what the colour is for\n';

const command = join(dirname(fileURLToPath(import.meta.url)), 'palette-main.ts');

let root: string;

function write(path: string, contents: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}

function git(...args: string[]): void {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
}

function check(env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, [command], {
    cwd: join(root, 'apps'),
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
  root = mkdtempSync(join(tmpdir(), 'palette-check-'));
  git('init', '--quiet');
  write('.gitignore', 'ignored/\n');
  write('apps/web/src/styles/_palette.scss', ':root {\n  --q-white: #fff;\n}\n');
  write('apps/web/src/styles/_tokens.scss', ':root {\n  --q-surface: var(--q-white);\n}\n');
  write('apps/web/src/app/card.scss', '.card {\n  background: var(--q-surface);\n}\n');
  write('ignored/old.scss', '.old { color: var(--q-white); }\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('npm run check:palette', () => {
  it('passes when only the tokens file reads the palette, from any folder of the repository', () => {
    expect(check()).toEqual({ status: 0, output: `✓ ${PASSED}` });
  });

  it('fails and lists each read of the palette with its place', () => {
    write('apps/web/src/app/card.scss', '.card {\n  background: var(--q-white);\n}\n');
    write('apps/web/src/app/tip.scss', '.tip { color: var(--q-white); }\n');

    expect(check()).toEqual({
      status: 1,
      output:
        `apps/web/src/app/card.scss:2: reads \`--q-white\`, ${READS}` +
        `apps/web/src/app/tip.scss:1: reads \`--q-white\`, ${READS}` +
        '\n2 problem(s) with the palette.\n',
    });
  });

  it('colours the tick green and the count red in a terminal that shows colours', () => {
    expect(check({ FORCE_COLOR: '1' }).output).toBe(`${GREEN}✓${RESET} ${PASSED}`);

    write('apps/web/src/app/tip.scss', '.tip { color: var(--q-white); }\n');
    const { output } = check({ FORCE_COLOR: '1' });

    expect(output).toContain(`${RED}1 problem(s)${RESET} with the palette.`);
  });
});
