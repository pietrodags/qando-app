// The command as it is run, `npm run demo:votes` from the repository's root: through its exit code
// and its output, with arguments it refuses before any request.
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const USAGE =
  'Uso: npm run demo:votes -- <enlace de votación> [--names "Lucía, Marcos, …"] [--people N] [--gana N]';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: dirname(fileURLToPath(import.meta.url)),
  encoding: 'utf8',
}).trim();

function demoVotes(...args: string[]) {
  return spawnSync('npm', ['run', '--silent', 'demo:votes', '--', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

describe('npm run demo:votes', () => {
  it('says what is missing and how to use it, and fails', () => {
    const run = demoVotes();
    expect({ status: run.status, output: run.stdout }).toEqual({
      status: 1,
      output: `Falta el enlace de votación.\n${USAGE}\n`,
    });
  });

  it('hands the tool its arguments', () => {
    const run = demoVotes('https://qando.app/vote/abc', '--people', '2');
    expect({ status: run.status, output: run.stdout }).toEqual({
      status: 1,
      output: `--people es un número de 3 a 30: «2».\n${USAGE}\n`,
    });
  });
});
