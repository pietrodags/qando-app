import { strykerConfig } from '../../stryker.base.mjs';

export default strykerConfig({
  breakAt: 70,
  // `main.ts`, `references-main.ts`, `comments-main.ts` and `palette-main.ts` are the process entry
  // points: what they decide (the files left unread) is tested only through the processes the tests
  // start, where no mutant is active.
  mutate: [
    'src/**/*.ts',
    '!src/**/*.test.ts',
    '!src/main.ts',
    '!src/references-main.ts',
    '!src/comments-main.ts',
    '!src/palette-main.ts',
  ],
});
