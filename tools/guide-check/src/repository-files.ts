import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface RepositoryFiles {
  /** From the repository's root, sorted. */
  readonly paths: readonly string[];
  /** A file's text by its path from the root, or nothing for a binary one. */
  readonly read: (path: string) => string | undefined;
}

/**
 * The files git knows in the repository that holds `cwd` (tracked, or new and not ignored, so
 * ignored output never counts) that are on disk: a file deleted but not yet staged is still listed
 * by git. A file with a zero byte is binary (an image, a font).
 */
export function repositoryFiles(cwd: string): RepositoryFiles {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  }).trim();
  const paths = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: root,
      encoding: 'utf8',
    },
  )
    .split('\0')
    .filter(
      (path) => path !== '' && statSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
    )
    .sort();
  const read = (path: string) => {
    const bytes = readFileSync(join(root, path));
    return bytes.includes(0) ? undefined : bytes.toString('utf8');
  };
  return { paths, read };
}
