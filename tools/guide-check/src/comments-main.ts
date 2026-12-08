// `npm run check:comments`: prints every problem of the repository's comments and fails if there is
// any. The files are those git knows (tracked, or new and not ignored), so ignored output never
// counts.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { styleText } from 'node:util';

import { commentProblems } from './comment-check.ts';

/** The check's own unit tests, whose strings hold names of every kind to try it: no code. */
const ownTests = new Set([
  'tools/guide-check/src/comment-check.test.ts',
  'tools/guide-check/src/comments-main.test.ts',
]);

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const paths = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\0')
  .filter((path) => path !== '')
  // A file deleted but not yet staged is still listed by git: it no longer counts.
  .filter((path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile())
  .sort();

// A file with a zero byte is binary (an image, a font): it has no text to read.
const problems = commentProblems(paths, (path) => {
  if (ownTests.has(path)) return undefined;
  const bytes = readFileSync(join(root, path));
  return bytes.includes(0) ? undefined : bytes.toString('utf8');
});

// Colours only where the stream shows them: a terminal without NO_COLOR, or FORCE_COLOR.
if (problems.length > 0) {
  const count = styleText('red', `${String(problems.length)} problem(s)`, {
    stream: process.stderr,
  });
  console.error(problems.join('\n'));
  console.error(`\n${count} in the comments.`);
  process.exitCode = 1;
} else {
  const green = styleText('green', '✓', { stream: process.stdout });
  console.log(
    `${green} no comment names what the repository does not hold, tells history or runs over 100 columns.`,
  );
}
