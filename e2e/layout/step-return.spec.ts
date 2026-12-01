// Going back to step 1 by its tab, as the browser draws it: the card grows back with what it holds
// laid out at its own height, and the step that leaves keeps the shape it had, its lists of hours
// too. The motion is held still at set points, so the checks do not depend on how often the
// browser draws. Once, on a phone's screen short enough for the lists of hours to show only some
// of their hours; the wizard sends nothing before its last step.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { openDates, openTimes } from './times-step.js';

declare global {
  interface Window {
    /** Holds the steps' motion still as soon as it starts (`holdTheMotion`), until `letGo`. */
    holdTheReturn?: () => void;
  }
}

test.use({
  viewport: { width: 375, height: 600 },
  contextOptions: { reducedMotion: 'no-preference' },
});

function stack(page: Page): Locator {
  return page.locator('app-step-stack');
}

/** From now on, holds the steps' motion still as soon as it starts. */
async function holdTheMotion(page: Page): Promise<void> {
  await stack(page).evaluate((stack) => {
    window.holdTheReturn = () => {
      for (const motion of stack.getAnimations({ subtree: true })) motion.playbackRate = 0;
    };
    stack.addEventListener('transitionrun', window.holdTheReturn, true);
  });
}

/** Holds every motion of the steps still at `fraction` of its duration, two frames later. */
async function heldAt(page: Page, fraction: number): Promise<void> {
  await stack(page).evaluate(async (stack, fraction) => {
    for (const motion of stack.getAnimations({ subtree: true })) {
      const { duration } = motion.effect?.getTiming() ?? {};
      motion.playbackRate = 0;
      if (typeof duration === 'number') motion.currentTime = fraction * duration;
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, fraction);
}

async function letGo(page: Page): Promise<void> {
  // The hold goes first: a motion that starts while the steps settle would hold them all again.
  await stack(page).evaluate((stack) => {
    if (window.holdTheReturn) {
      stack.removeEventListener('transitionrun', window.holdTheReturn, true);
      delete window.holdTheReturn;
    }
    for (const motion of stack.getAnimations({ subtree: true })) motion.playbackRate = 1;
  });
  await stepsSettled(page);
}

async function height(element: Locator): Promise<number> {
  return element.evaluate((element) => element.getBoundingClientRect().height);
}

async function heights(step: Locator): Promise<number[]> {
  return step
    .locator('.hours')
    .evaluateAll((lists) => lists.map((list) => list.getBoundingClientRect().height));
}

test('going back to step 1, the card grows back with what it holds at its own height', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
  await openDates(page, { running: true });
  await holdTheMotion(page);

  await page.getByRole('button', { name: 'paso 1', exact: true }).click();

  const first = page.locator('app-step-stack > section.step').first();
  await expect(first).toHaveClass(/returning/);
  await heldAt(page, 0.5);
  const growing = await height(first.locator('.body'));
  const holds = await height(first.locator('.content'));
  await letGo(page);
  const whole = await height(first.locator('.content'));
  expect(growing).toBeGreaterThan(0);
  expect(growing).toBeLessThan(whole);
  expect(holds).toBe(whole);
  expect(await height(first.locator('.body'))).toBe(whole);
});

test('going back to step 1, the lists of hours keep their height while the times step leaves', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
  await openTimes(page, { running: true });
  const shown = await heights(currentStep(page));
  const whole = await currentStep(page)
    .locator('.hours')
    .first()
    .evaluate((list) => list.scrollHeight);
  expect(shown[0]).toBeLessThan(whole);
  await holdTheMotion(page);

  await page.getByRole('button', { name: 'paso 1', exact: true }).click();

  const leaving = page.locator('app-step-stack > section.step.leaving').last();
  await expect(leaving.locator('.hours')).toHaveCount(shown.length);
  await heldAt(page, 0.5);
  expect(await heights(leaving)).toEqual(shown);
});
