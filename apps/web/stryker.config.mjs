import { strykerConfig } from '../../stryker.base.mjs';
import { landing, parts } from './stryker.parts.mjs';

// The development-only pages and the tests' helpers are tools, not product: left out of the
// build and of the score. The waves' drawing is data (the points of each ribbon), not logic,
// and is built when its module loads, so each of its mutants would run the whole suite.
const mutate = [
  'src/**/*.ts',
  '!src/**/*.spec.ts',
  '!src/main.ts',
  '!src/app/dev/**',
  '!src/test/**',
  '!src/app/core/layout/waves-background/wave-compositions.ts',
];

const config = strykerConfig({
  breakAt: 70,
  mutate,
  parts,
});
// The landing's tests play its demos on the wizard's own steps: run against the other folders'
// mutants, they take more time than all the rest and kill hardly any.
const withLanding =
  process.env.STRYKER_PART === undefined ||
  config.mutate.some((pattern) => pattern.startsWith(landing));

export default {
  ...config,
  testRunner: 'vitest-spec-files',
  plugins: [...(config.plugins ?? []), './stryker-spec-files.mjs'],
  vitest: {
    configFile: withLanding
      ? 'vitest-stryker.config.mts'
      : 'vitest-stryker-without-landing.config.mts',
    // The compiled specs are bundles, so Vitest cannot tell which tests import a mutated file.
    related: false,
  },
  buildCommand:
    'ng test --watch=false --dump-virtual-files --runner-config vitest-stryker-build.config.mts',
};
