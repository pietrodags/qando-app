// A change of step with the page scrolled down, as the browser draws it: the page glides to its
// top along the fold of the step that changes the page's height, forward and back, and the steps
// that go leave it only once it is there (a page shorter under its scroll is put back by the
// browser at once, everything on it jumping). The motion is held still at set points, so the
// checks do not depend on how often the browser draws. And a finger's tap leaves no tab lifted, as
// a mouse over it does. Once, on a phone's screen short enough for the dates step to scroll; the
// wizard sends nothing before its last step.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { day } from '../steps/dates-calendar.js';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { openDates } from './times-step.js';

declare global {
  interface Window {
    /** Holds the steps' motion still as soon as it starts (`holdTheMotion`). */
    holdTheMotion?: () => void;
  }
}

test.use({ viewport: { width: 375, height: 600 } });

/** Where the page was, held still: how far down, and how far the fold it follows was. */
interface Held {
  readonly scrollY: number;
  readonly progress: number;
}

function stack(page: Page): Locator {
  return page.locator('app-step-stack');
}

/**
 * From now on, holds the steps' motion still as soon as it starts, for the test to place it
 * (`heldAt`): the change of step is drawn a frame or two after the press.
 */
async function holdTheMotion(page: Page): Promise<void> {
  await stack(page).evaluate((stack) => {
    window.holdTheMotion = () => {
      for (const motion of stack.getAnimations({ subtree: true })) motion.playbackRate = 0;
    };
    stack.addEventListener('transitionrun', window.holdTheMotion, true);
  });
}

/** The fold of step `n` has started. */
async function folding(page: Page, n: number): Promise<void> {
  await expect
    .poll(() =>
      stack(page).evaluate(
        (stack, n) =>
          stack
            .querySelector(`section.step:nth-of-type(${String(n)}) .body`)
            ?.getAnimations()
            .some(
              (motion) =>
                motion instanceof CSSTransition &&
                motion.transitionProperty === 'grid-template-rows',
            ) ?? false,
        n,
      ),
    )
    .toBe(true);
}

/**
 * Holds every motion of the steps still at `fraction` of its duration and answers, two frames
 * later, how far down the page is and how far along its curve the fold of step `n` is.
 */
async function heldAt(page: Page, fraction: number, n: number): Promise<Held> {
  return stack(page).evaluate(
    async (stack, [fraction, n]) => {
      for (const motion of stack.getAnimations({ subtree: true })) {
        const { duration } = motion.effect?.getTiming() ?? {};
        motion.playbackRate = 0;
        if (typeof duration === 'number') motion.currentTime = fraction * duration;
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const fold = stack
        .querySelector(`section.step:nth-of-type(${String(n)}) .body`)
        ?.getAnimations()
        .find(
          (motion) =>
            motion instanceof CSSTransition && motion.transitionProperty === 'grid-template-rows',
        );
      return {
        scrollY: window.scrollY,
        progress: fold?.effect?.getComputedTiming().progress ?? Number.NaN,
      };
    },
    [fraction, n] as const,
  );
}

/**
 * The page, held at a quarter, half and three quarters of the motion, is where the fold of step
 * `n` is: the step whose body changes the page's height.
 */
async function expectFollowsTheFold(page: Page, start: number, n: number): Promise<void> {
  await folding(page, n);
  for (const fraction of [0.25, 0.5, 0.75]) {
    const { scrollY, progress } = await heldAt(page, fraction, n);
    expect(progress).toBeGreaterThan(0);
    expect(progress).toBeLessThan(1);
    expect(Math.abs(scrollY - start * (1 - progress))).toBeLessThanOrEqual(1);
  }
}

/** The motions of the steps (or of `within`) go on from where they were held. */
async function letGo(within: Locator): Promise<void> {
  await within.evaluate((element) => {
    if (window.holdTheMotion) {
      element.removeEventListener('transitionrun', window.holdTheMotion, true);
      delete window.holdTheMotion;
    }
    for (const motion of element.getAnimations({ subtree: true })) motion.playbackRate = 1;
  });
}

async function scrollToTheBottom(page: Page): Promise<number> {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  return page.evaluate(() => window.scrollY);
}

async function atTheTopOnceStill(page: Page): Promise<void> {
  await letGo(stack(page));
  await stepsSettled(page);
  await expect(page.locator('app-step-stack > section.step.leaving')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
}

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('going back from a step scrolled down, the page glides to its top with the card, and the step that goes waits for it', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
    await openDates(page, { running: true });
    const start = await scrollToTheBottom(page);
    expect(start).toBeGreaterThan(60);
    await holdTheMotion(page);

    await currentStep(page).getByRole('button', { name: 'Volver al paso 1', exact: true }).click();

    await expectFollowsTheFold(page, start, 1);
    // Its own fade over, the step that goes stays while the page is not yet at its top.
    const leaving = page.locator('app-step-stack > section.step.leaving');
    await leaving.evaluate(async (step) => {
      for (const motion of step.getAnimations({ subtree: true })) {
        motion.playbackRate = 1;
        motion.finish();
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(leaving).toHaveCount(1);
    await atTheTopOnceStill(page);
  });

  test('going forward from a step scrolled down, the page glides to its top with the cards', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
    await openDates(page, { running: true });
    await day(page, '2026-06-20').click();
    const start = await scrollToTheBottom(page);
    expect(start).toBeGreaterThan(60);
    await holdTheMotion(page);

    await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();

    await expectFollowsTheFold(page, start, 2);
    await atTheTopOnceStill(page);
  });
});

test.describe('under a finger', () => {
  test.use({ hasTouch: true });

  test('the tab of the step left behind is not lifted', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
    await page.goto('/');
    await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');

    await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).tap();
    await stepsSettled(page);

    const tab = page.locator('app-step-stack > section.step.folded').first();
    expect(await tab.evaluate((step) => new DOMMatrix(getComputedStyle(step).transform).f)).toBe(0);
  });
});

test('a tab rises a little under the mouse', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await openDates(page);
  const tab = page.locator('app-step-stack > section.step.folded').first();

  await tab.hover();
  await stepsSettled(page);

  expect(await tab.evaluate((step) => new DOMMatrix(getComputedStyle(step).transform).f)).toBe(-5);
});
