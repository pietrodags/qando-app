// `npm run check:palette`: prints every read of a palette colour outside the tokens file, and every
// var() in the palette's own, and fails if there is any.
import { styleText } from 'node:util';

import { paletteProblems } from './palette-check.ts';
import { repositoryFiles } from './repository-files.ts';

const { paths, read } = repositoryFiles(process.cwd());
const problems = paletteProblems(paths, read);

// Colours only where the stream shows them: a terminal without NO_COLOR, or FORCE_COLOR.
if (problems.length > 0) {
  const count = styleText('red', `${String(problems.length)} problem(s)`, {
    stream: process.stderr,
  });
  console.error(problems.join('\n'));
  console.error(`\n${count} with the palette.`);
  process.exitCode = 1;
} else {
  const green = styleText('green', '✓', { stream: process.stdout });
  console.log(`${green} only _tokens.scss reads the palette.`);
}
