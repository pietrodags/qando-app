// Shared StrykerJS settings; each workspace has a `stryker.config.mjs` that extends them.
// Run with `npm run mutation` (all workspaces) or `npm run mutation --workspace <name>`.

const REST = 'rest';

/**
 * A workspace whose run is too long for one CI job gives `parts`, each a list of patterns under
 * its name: CI runs them in parallel (`STRYKER_PART=<name>`), each held to the threshold on its
 * own. A part takes the files of its patterns minus those of the parts before it, and `rest` every
 * other file of `mutate`, so every file is in exactly one part, new files included. Without
 * `STRYKER_PART` every file is mutated.
 * @param {{
 *   breakAt: number,
 *   mutate: string[],
 *   vitestConfig?: string,
 *   parts?: Record<string, string[]>,
 * }} options
 * @param {Record<string, string | undefined>} [env] where `STRYKER_PART` is read
 * @returns {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export function strykerConfig({ breakAt, mutate, vitestConfig, parts }, env = process.env) {
  return {
    testRunner: 'vitest',
    plugins: ['@stryker-mutator/vitest-runner'],
    vitest: vitestConfig ? { configFile: vitestConfig } : {},
    incremental: true,
    ...partOf(mutate, parts, env),
    // The score that fails the run; `high` and `low` only colour the report.
    thresholds: { high: 90, low: breakAt, break: breakAt },
    reporters: ['clear-text', 'progress', 'html', 'json'],
    htmlReporter: { fileName: 'reports/mutation/mutation.html' },
    jsonReporter: { fileName: 'reports/mutation/mutation.json' },
    allowEmpty: true,
    tempDirName: '.stryker-tmp',
    cleanTempDir: 'always',
  };
}

/**
 * @param {Record<string, string[]>} parts
 * @returns {string[]} every value `STRYKER_PART` can have
 */
export function partNames(parts) {
  return [...Object.keys(parts), REST];
}

/**
 * The files one part mutates and its incremental report. StrykerJS applies the patterns in
 * order, so a part takes its own files minus those of the parts before it and minus the ones
 * `mutate` leaves out (its patterns starting with `!`).
 * @param {string[]} mutate
 * @param {Record<string, string[]> | undefined} parts
 * @param {Record<string, string | undefined>} env
 */
function partOf(mutate, parts, env) {
  if (parts !== undefined) {
    refuseFilesInNoPart(mutate, parts);
  }
  const part = env.STRYKER_PART;
  if (parts === undefined || part === undefined) {
    return { mutate, incrementalFile: 'reports/stryker-incremental.json' };
  }
  const names = partNames(parts);
  const index = names.indexOf(part);
  if (index === -1) {
    throw new Error(`STRYKER_PART must be one of ${names.join(', ')}, not "${part}"`);
  }
  const leftOut = mutate.filter((pattern) => pattern.startsWith('!'));
  const own = part === REST ? mutate.filter((pattern) => !pattern.startsWith('!')) : parts[part];
  const before = Object.values(parts).slice(0, index).flat();
  return {
    mutate: [...own, ...before.map((pattern) => `!${pattern}`), ...leftOut],
    incrementalFile: `reports/stryker-incremental-part-${part}.json`,
  };
}

/**
 * Refuses the settings whose split would leave a file in no part, every part passing all the
 * same: a part named as the one that takes every other file, a file of `mutate` taken back after
 * one of its "!" patterns (each part puts them after its own files), a "!" pattern in a part (an
 * "!" before it in the parts after it matches no file), and some lines of a file in a part (a "!"
 * before it takes the whole file from the parts after it).
 * @param {string[]} mutate
 * @param {Record<string, string[]>} parts
 */
function refuseFilesInNoPart(mutate, parts) {
  if (Object.hasOwn(parts, REST)) {
    throw new Error(`No part can be named "${REST}": it is the part that takes every other file`);
  }
  const firstLeftOut = mutate.findIndex((pattern) => pattern.startsWith('!'));
  const takenBack =
    firstLeftOut === -1
      ? undefined
      : mutate.slice(firstLeftOut).find((pattern) => !pattern.startsWith('!'));
  if (takenBack !== undefined) {
    throw new Error(
      `With parts, the patterns of mutate that leave files out come after every file: "${takenBack}" comes after one`,
    );
  }
  for (const pattern of Object.values(parts).flat()) {
    if (pattern.startsWith('!')) {
      throw new Error(
        `A part lists the files it takes, not "${pattern}": files are left out in mutate`,
      );
    }
    // StrykerJS's ranges: `file:line-line` or `file:line:column-line:column`.
    if (/:\d+(:\d+)?-\d+(:\d+)?$/.test(pattern)) {
      throw new Error(`A part takes whole files, not the lines of "${pattern}"`);
    }
  }
}
