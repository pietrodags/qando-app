// Run in a workspace before its mutation testing (the `premutation` script): an incremental run
// keeps the results of the files it no longer mutates and counts them in its score, so a file that
// went to another part would be scored in both.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * @template {{ files: Record<string, unknown> }} Report
 * @param {Report} report an incremental report of StrykerJS's
 * @param {string[]} mutate the patterns of the files the run mutates
 * @returns {Report} the report without the results of the other files
 */
export function ownResults(report, mutate) {
  return {
    ...report,
    files: Object.fromEntries(
      Object.entries(report.files).filter(([file]) => isMutated(file, mutate)),
    ),
  };
}

/**
 * @param {string} file
 * @param {string[]} mutate
 */
function isMutated(file, mutate) {
  const last = mutate.findLast((pattern) =>
    path.posix.matchesGlob(file, pattern.replace(/^!/, '')),
  );
  return last !== undefined && !last.startsWith('!');
}

if (import.meta.main) {
  const { default: config } = await import(pathToFileURL(path.resolve('stryker.config.mjs')).href);
  const { incrementalFile, mutate } = config;
  if (existsSync(incrementalFile)) {
    const report = JSON.parse(readFileSync(incrementalFile, 'utf8'));
    writeFileSync(incrementalFile, JSON.stringify(ownResults(report, mutate)));
  }
}
