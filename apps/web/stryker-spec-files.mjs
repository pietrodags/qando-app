// StrykerJS cannot drive `ng test`, so Vitest runs the specs `ng test --dump-virtual-files`
// compiles (`vitest-stryker.config.mts`). An incremental run tells a test from the last run's by
// its file, its place in that file and its name, and diffs that file's code to find the tests that
// changed; the compiled files exist only in StrykerJS's working copy, so left in them every test is
// taken for a new one and nearly every mutant runs again. Reported in its spec file, a test is new
// or changed only when that spec is.
//
// Without a place (Vitest records none through the compiled file's source map) a test spans its
// whole file: any edit to a spec, its shared setup included, runs again every mutant its tests
// killed. Placing each test where it is written would rerun fewer, but an edit to the setup above a
// spec's first test would change no test and the old results of their mutants would be reused.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  commonTokens,
  declareFactoryPlugin,
  PluginKind,
  tokens,
} from '@stryker-mutator/api/plugin';
import { DryRunStatus } from '@stryker-mutator/api/test-runner';
import { strykerPlugins as vitestPlugins } from '@stryker-mutator/vitest-runner';

/** @typedef {import('@stryker-mutator/api/test-runner').TestResult} TestResult */

/**
 * A compiled file's map (`<file>.map`) names its spec: its one `.spec.ts` source, relative to
 * `folder` as the Angular CLI writes it. A test whose spec is not found that way is left as it was.
 * @param {TestResult[]} tests
 * @param {string} folder the web's folder
 * @returns {TestResult[]}
 */
export function inSpecFiles(tests, folder) {
  /** @type {Map<string, string | undefined>} */
  const specs = new Map();
  return tests.map((test) => {
    if (test.fileName === undefined) {
      return test;
    }
    if (!specs.has(test.fileName)) {
      specs.set(test.fileName, specOf(test.fileName, folder));
    }
    const spec = specs.get(test.fileName);
    if (spec === undefined) {
      return test;
    }
    // A place in the compiled file is not a place in the spec.
    const { startPosition: _place, ...rest } = test;
    return { ...rest, fileName: spec };
  });
}

/**
 * @param {string} compiled
 * @param {string} folder
 * @returns {string | undefined}
 */
function specOf(compiled, folder) {
  const mapFile = `${compiled}.map`;
  if (!existsSync(mapFile)) {
    return undefined;
  }
  /** @type {{ sources: string[] }} */
  const { sources } = JSON.parse(readFileSync(mapFile, 'utf8'));
  const specs = sources.filter((source) => source.endsWith('.spec.ts'));
  if (specs.length !== 1) {
    return undefined;
  }
  const spec = path.resolve(folder, specs[0]);
  return existsSync(spec) ? spec : undefined;
}

const [vitest] = vitestPlugins;

/** @param {import('@stryker-mutator/api/plugin').Injector} injector */
function createRunner(injector) {
  const runner = vitest.factory(injector);
  /** @type {import('@stryker-mutator/api/test-runner').TestRunner} */
  const inSpecs = {
    capabilities: () => runner.capabilities(),
    init: () => runner.init(),
    async dryRun(options) {
      const result = await runner.dryRun(options);
      // The test runner works in StrykerJS's working copy of the web's folder.
      return result.status === DryRunStatus.Complete
        ? { ...result, tests: inSpecFiles(result.tests, process.cwd()) }
        : result;
    },
    mutantRun: (options) => runner.mutantRun(options),
    dispose: () => runner.dispose(),
  };
  return inSpecs;
}
createRunner.inject = tokens(commonTokens.injector);

export const strykerPlugins = [
  declareFactoryPlugin(PluginKind.TestRunner, 'vitest-spec-files', createRunner),
];
