// Shared StrykerJS settings; each workspace has a `stryker.config.mjs` that extends them.
// Run with `npm run mutation` (all workspaces) or `npm run mutation --workspace <name>`.

/**
 * The settings of a workspace's mutation testing.
 *
 * A workspace whose run is too long for one CI job gives `parts`: CI runs them in parallel
 * (`STRYKER_PART=1` … one more than the lists, `STRYKER_PARTS` how many it runs), each held to
 * the threshold on its own and with its own incremental report. Each list of patterns is a part,
 * minus the files of the lists before it, and the part after the last list takes every other file
 * of `mutate`, so every file is in exactly one part, new files included. Without `STRYKER_PART`
 * every file is mutated, as locally. Refuses a part that is not one of them, and a run whose
 * number of parts is another: with fewer than here, some files would be left out and nothing
 * would fail.
 * @param {{ breakAt: number, mutate: string[], vitestConfig?: string, parts?: string[][] }} options
 * @param {Record<string, string | undefined>} [env] where `STRYKER_PART` and `STRYKER_PARTS` are read
 * @returns {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export function strykerConfig({ breakAt, mutate, vitestConfig, parts }, env = process.env) {
  return {
    testRunner: 'vitest',
    plugins: ['@stryker-mutator/vitest-runner'],
    vitest: vitestConfig ? { configFile: vitestConfig } : {},
    // Only changed code and its tests are mutated again; the rest is reused from the last run.
    incremental: true,
    ...partOf(mutate, parts, env),
    // The score that fails the run; `high` and `low` only colour the report.
    thresholds: { high: 90, low: breakAt, break: breakAt },
    reporters: ['clear-text', 'progress', 'html', 'json'],
    htmlReporter: { fileName: 'reports/mutation/mutation.html' },
    jsonReporter: { fileName: 'reports/mutation/mutation.json' },
    // A workspace with no code to mutate yet passes instead of failing.
    allowEmpty: true,
    tempDirName: '.stryker-tmp',
    cleanTempDir: 'always',
  };
}

/**
 * The files one part mutates and its incremental report. StrykerJS applies the patterns in
 * order, so a part takes its own files minus those of the lists before it and minus the ones
 * `mutate` leaves out (its patterns starting with `!`).
 * @param {string[]} mutate
 * @param {string[][] | undefined} parts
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
  const count = parts.length + 1;
  const index = Number(part) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new Error(`STRYKER_PART must be 1 to ${count}, not "${part}"`);
  }
  const running = env.STRYKER_PARTS;
  if (running !== undefined && Number(running) !== count) {
    throw new Error(`There are ${count} parts and STRYKER_PARTS says ${running} are run`);
  }
  const leftOut = mutate.filter((pattern) => pattern.startsWith('!'));
  const own = parts[index] ?? mutate.filter((pattern) => !pattern.startsWith('!'));
  const before = parts.slice(0, index).flat();
  return {
    mutate: [...own, ...before.map((pattern) => `!${pattern}`), ...leftOut],
    // A report keeps the results of files it no longer mutates, so a part run after a full one
    // would be scored on files that are not its own.
    incrementalFile: `reports/stryker-incremental-part-${part}.json`,
  };
}

/**
 * Refuses the settings whose split would leave a file in no part, every part passing all the
 * same: a file of `mutate` taken back after one of its "!" patterns (each part puts them after
 * its own files), a "!" pattern in a part (an "!" before it in the parts after it matches no
 * file), and some lines of a file in a part (a "!" before it takes the whole file from the
 * parts after it).
 * @param {string[]} mutate
 * @param {string[][]} parts
 */
function refuseFilesInNoPart(mutate, parts) {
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
  for (const pattern of parts.flat()) {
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
