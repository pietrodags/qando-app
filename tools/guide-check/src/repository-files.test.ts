import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { repositoryFiles } from './repository-files.ts';

let root: string;

function write(path: string, contents: string | Uint8Array): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}

function git(...args: string[]): void {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
  execFileSync('git', [...identity, '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function commit(): void {
  git('commit', '--quiet', '--all', '--message', 'commit');
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'repository-files-'));
  git('init', '--quiet');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('repositoryFiles', () => {
  it('lists from any folder the files git knows that are on disk, by their path from the root, sorted', () => {
    write('.gitignore', 'out/\n');
    write('src/b.ts', 'b');
    write('gone.ts', 'g');
    write('out/built.js', 'x');
    git('add', '.gitignore', 'src/b.ts', 'gone.ts');
    write('a-new.md', 'n');
    rmSync(join(root, 'gone.ts'));

    expect(repositoryFiles(join(root, 'src')).paths).toEqual([
      '.gitignore',
      'a-new.md',
      'src/b.ts',
    ]);
  });

  it('lists once a file in conflict, which git lists once for each side', () => {
    write('a.ts', 'base\n');
    git('add', 'a.ts');
    commit();
    git('checkout', '--quiet', '-b', 'other');
    write('a.ts', 'other\n');
    commit();
    git('checkout', '--quiet', '-');
    write('a.ts', 'main\n');
    commit();

    expect(() => {
      git('merge', '--quiet', 'other');
    }).toThrow();
    expect(repositoryFiles(root).paths).toEqual(['a.ts']);
  });

  it('reads a file by its path from the root, and nothing of one with a zero byte', () => {
    write('src/a.ts', 'const a = 1;\n');
    write('logo.png', Buffer.from('\u0089PNG\u0000 text \u0000', 'latin1'));

    const { read } = repositoryFiles(join(root, 'src'));

    expect(read('src/a.ts')).toBe('const a = 1;\n');
    expect(read('logo.png')).toBeUndefined();
  });
});
