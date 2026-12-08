// `npm run check:comments`: prints every problem of the repository's comments and fails if there is
// any.
import { styleText } from 'node:util';

import { commentProblems } from './comment-check.ts';
import { repositoryFiles } from './repository-files.ts';

/** The check's own unit tests, whose strings hold names of every kind to try it: no code. */
const ownTests = new Set([
  'tools/guide-check/src/comment-check.test.ts',
  'tools/guide-check/src/comments-main.test.ts',
]);

const { paths, read } = repositoryFiles(process.cwd());
const problems = commentProblems(paths, read, ownTests);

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
