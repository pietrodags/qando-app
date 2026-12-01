// A change of step with the page scrolled down, as the browser draws it frame by frame: the page
// glides to its top together with the cards, forward and back, and nothing on it jumps when the
// steps that go leave it (a page shorter under its scroll is put back by the browser at once).
// And a finger's tap leaves no tab lifted, as a mouse over it does. Once, on a phone's screen
// short enough for the dates step to scroll; the wizard sends nothing before its last step.
import { expect, type Page, test } from '@playwright/test';
import { day } from '../steps/dates-calendar.js';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { openDates } from './times-step.js';

/** What a frame drew: how far down the page is, and where the first step starts on screen. */
interface Seen {
  readonly scrollY: number;
  readonly firstTop: number;
}

declare global {
  interface Window {
    seenFrames?: Seen[];
  }
}

test.use({ viewport: { width: 375, height: 600 } });

/** Records, from now on, every frame's scroll and where the first step starts on screen. */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const frames: Seen[] = [];
    window.seenFrames = frames;
    const look = (): void => {
      const first = document.querySelector('app-step-stack > section.step');
      frames.push({
        scrollY: window.scrollY,
        firstTop: first?.getBoundingClientRect().top ?? Number.NaN,
      });
      if (window.seenFrames === frames) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

/** The frames recorded once the steps that go have left and the page is at its top. */
async function framesOnceStill(page: Page): Promise<Seen[]> {
  await stepsSettled(page);
  await expect(page.locator('app-step-stack > section.step.leaving')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  return page.evaluate(() => {
    const frames = window.seenFrames ?? [];
    delete window.seenFrames;
    return frames;
  });
}

/** The most anything at the page's start moved on screen from one frame to the next, in px. */
function largestStep(frames: readonly Seen[]): number {
  return Math.max(
    ...frames
      .slice(1)
      .map((frame, index) => Math.abs(frame.firstTop - (frames[index]?.firstTop ?? 0))),
  );
}

/** How many frames drew the page between where it started and its top: it glided. */
function glidingFrames(frames: readonly Seen[]): number {
  const start = frames[0]?.scrollY ?? 0;
  return frames.filter(({ scrollY }) => scrollY > 0 && scrollY < start).length;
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
    expect(await scrollToTheBottom(page)).toBeGreaterThan(60);
    await recordFrames(page);

    await currentStep(page).getByRole('button', { name: 'Volver al paso 1', exact: true }).click();
    const frames = await framesOnceStill(page);

    expect(glidingFrames(frames)).toBeGreaterThan(5);
    expect(largestStep(frames)).toBeLessThan(25);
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
    const frames = await framesOnceStill(page);

    expect(glidingFrames(frames)).toBeGreaterThan(5);
    expect(largestStep(frames)).toBeLessThan(25);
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
