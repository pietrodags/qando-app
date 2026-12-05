import { createBdd } from 'playwright-bdd';
import { expectAccessible } from '../accessibility.js';
import { test } from './fixtures.js';

const { AfterStep } = createBdd(test);

// A step that passes through a state and leaves it (a dialog it opens and closes) checks that state
// itself.
AfterStep(async ({ page, myVote }) => {
  for (const shown of new Set([page, myVote.page])) {
    await expectAccessible(shown);
  }
});
