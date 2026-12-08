// `npm run check:guide`: prints where the code guide and the code disagree and fails if they do.
import { styleText } from 'node:util';

import { guideProblems } from './guide-check.ts';
import { repositoryFiles } from './repository-files.ts';

const { paths, read } = repositoryFiles(process.cwd());
// Only the guide and the TypeScript sources are read, none of them binary.
const text = (path: string) => read(path) ?? '';

const problems = guideProblems(text('docs/code-guide.md'), paths, text);
// Colours only where the stream shows them: a terminal without NO_COLOR, or FORCE_COLOR.
if (problems.length > 0) {
  const red = (text: string) => styleText('red', text, { stream: process.stderr });
  console.error(problems.map((problem) => problem.replace(/^✗/, red('✗'))).join('\n'));
  console.error(
    `\n${red(`${String(problems.length)} problem(s)`)}: update docs/code-guide.md (rules at its top).`,
  );
  process.exitCode = 1;
} else {
  const green = styleText('green', '✓', { stream: process.stdout });
  console.log(
    `${green} docs/code-guide.md names every folder, export and component input and output.`,
  );
}
