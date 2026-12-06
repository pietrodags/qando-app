import { strykerConfig } from '../../stryker.base.mjs';

export default strykerConfig({
  breakAt: 70,
  // `main.ts` is the process entry point: it only hands the command line, the network, the waiting
  // and the terminal to the run.
  mutate: ['src/**/*.ts', '!src/**/*.test.ts', '!src/main.ts'],
});
