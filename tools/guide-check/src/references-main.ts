// `npm run check:references`: prints every identifier that points to a document outside this
// repository and fails if there is any.
import { basename } from 'node:path';
import { styleText } from 'node:util';

import { foreignReferences } from './foreign-references.ts';
import { repositoryFiles } from './repository-files.ts';

/** The check's own unit tests: the one file that has to write such identifiers, to try them. */
const ownTests = 'tools/guide-check/src/foreign-references.test.ts';
/** Written by npm, not by a person: nobody words it or reads it for its reasons. */
const lockFile = 'package-lock.json';

const { paths, read } = repositoryFiles(process.cwd());
const files = paths
  .filter((path) => path !== ownTests && basename(path) !== lockFile)
  .flatMap((path) => {
    const text = read(path);
    return text === undefined ? [] : [{ path, text }];
  });

const references = foreignReferences(files);
// Colours only where the stream shows them: a terminal without NO_COLOR, or FORCE_COLOR.
if (references.length > 0) {
  const count = styleText('red', `${String(references.length)} reference(s)`, {
    stream: process.stderr,
  });
  console.error(references.join('\n'));
  console.error(`\n${count} to documents outside this repository.`);
  process.exitCode = 1;
} else {
  const green = styleText('green', '✓', { stream: process.stdout });
  console.log(`${green} no file points to a document that is not in this repository.`);
}
