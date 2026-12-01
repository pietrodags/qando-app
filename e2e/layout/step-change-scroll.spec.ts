// A change of step with the page scrolled down, as the browser draws it frame by frame: the page
// glides to its top together with the cards, forward and back, and nothing on it jumps when the
// steps that go leave it (a page shorter under its scroll is put back by the browser at once).
// And a finger's tap leaves no tab lifted, as a mouse over it does. Once, on a phone's screen
// short enough for the dates step to scroll; the wizard sends nothing before its last step.
import { expect, type Page, test } from '@playwright/test';
import { day } from '../steps/dates-calendar.js';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { openDates } from './times-step.js';

declare global {
  interface Window {
    /** How far down the page was in each frame drawn. */
    seenFrames?: number[];
  }
}

test.use({ viewport: { width: 375, height: 600 } });

/** Records, from now on, how far down the page is in every frame. */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frames: number[] = [];
    window.seenFrames = frames;
    const look = (): void => {
      frames.push(window.scrollY);
      if (window.seenFrames === frames) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

/** The frames recorded once the steps that go have left and the page is at its top. */
async function framesOnceStill(page: Page): Promise<number[]> {
  await stepsSettled(page);
  await expect(page.locator('app-step-stack > section.step.leaving')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  return page.evaluate(() => {
    const frames = window.seenFrames ?? [];
    delete window.seenFrames;
    return frames;
  });
}

/**
 * The page glided from `start` to its top, whatever the frame rate: it was drawn somewhere between,
 * it never went back down, and it reached the top from the half nearest to it. A page put back by
 * the browser at once goes from where it was to its top in one frame.
 */
function expectGlided(frames: readonly number[], start: number): void {
  expect(frames.some((y) => y > 0 && y < start)).toBe(true);
  expect(frames.every((y, index) => index === 0 || y <= (frames[index - 1] ?? y))).toBe(true);
  const lastBeforeTheTop = frames.filter((y) => y > 0).at(-1) ?? 0;
  expect(lastBeforeTheTop).toBeLessThan(start / 2);
}

async function scrollToTheBottom(page: Page): Promise<number> {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  return page.evaluate(() => window.scrollY);
}

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('going back from a step scrolled down, the page glides to its top with the card, and nothing jumps', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
    await openDates(page, { running: true });
    const start = await scrollToTheBottom(page);
    expect(start).toBeGreaterThan(60);
    await recordFrames(page);

    await currentStep(page).getByRole('button', { name: 'Volver al paso 1', exact: true }).click();

    expectGlided(await framesOnceStill(page), start);
  });

  test('going forward from a step scrolled down, the page glides to its top with the cards, and nothing jumps', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'layout phone', 'once, on a phone');
    await openDates(page, { running: true });
    await day(page, '2026-06-20').click();
    const start = await scrollToTheBottom(page);
    expect(start).toBeGreaterThan(60);
    await recordFrames(page);

    await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();

    expectGlided(await framesOnceStill(page), start);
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
