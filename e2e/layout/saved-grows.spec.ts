// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { columns, mark, openTimes, pill, rangeWithTheKeyboard, saveRange } from './times-step.js';

// With motion: it watches the card as it grows and shrinks.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** How long the frames are recorded for: the motion takes 0.4 s, and the press a moment. */
const RECORDED_MS = 1200;

interface Frame {
  /** How tall the card is. */
  readonly card: number;
  /** How far down the card what is under the saved times or ranges starts. */
  readonly under: number;
}

async function framesWhile(page: Page, under: string, act: () => Promise<void>): Promise<Frame[]> {
  const recording = currentStep(page).evaluate(
    (card, { ms, selector }) =>
      new Promise<Frame[]>((resolve, reject) => {
        const frames: Frame[] = [];
        const start = performance.now();
        const frame = (): void => {
          const below = card.querySelector(selector);
          if (!below) {
            reject(new Error(`No ${selector}`));
            return;
          }
          const { top, height } = card.getBoundingClientRect();
          frames.push({ card: height, under: below.getBoundingClientRect().top - top });
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else resolve(frames);
        };
        // As it is before the press, whose frame may be the next one.
        frame();
      }),
    { ms: RECORDED_MS, selector: under },
  );
  await act();
  return recording;
}

/** From the first frame to the last, a little at each one, never back nor past the end. */
function expectSmooth(lengths: readonly number[], least: number): void {
  const first = lengths[0] ?? NaN;
  const last = lengths.at(-1) ?? NaN;
  const way = Math.sign(last - first);
  expect(Math.abs(last - first)).toBeGreaterThanOrEqual(least);
  for (const [place, length] of lengths.entries()) {
    const before = lengths[place - 1] ?? first;
    expect((length - before) * way, `frame ${String(place)}`).toBeGreaterThan(-1);
    expect((last - length) * way, `frame ${String(place)}`).toBeGreaterThan(-1);
  }
  if (least === 0) return;
  const between = lengths.filter(
    (length) => (length - first) * way > 1 && (last - length) * way > 1,
  );
  expect(between.length).toBeGreaterThan(5);
}

async function press(page: Page, button: Locator): Promise<void> {
  await button.focus();
  await page.keyboard.press('Enter');
}

const remove = (page: Page): Locator => currentStep(page).locator('app-saved-pills .remove');

test('The card grows smoothly as the first range is saved, and shrinks as the last is deleted', async ({
  page,
}) => {
  await rangeWithTheKeyboard(page, { running: true });

  const saved = await framesWhile(page, '.tools', () => press(page, saveRange(page)));
  await expect(currentStep(page).locator('app-saved-pills li.pill')).toHaveCount(1);
  expectSmooth(
    saved.map(({ card }) => card),
    50,
  );
  expectSmooth(
    saved.map(({ under }) => under),
    50,
  );

  const deleted = await framesWhile(page, '.tools', () => press(page, remove(page)));
  await expect(currentStep(page).locator('app-saved-pills')).toHaveCount(0);
  expectSmooth(
    deleted.map(({ card }) => card),
    50,
  );
  expect(deleted.at(-1)?.card).toBeCloseTo(saved[0]?.card ?? NaN, 0);
});

test('The card grows and shrinks smoothly as a time is saved and deleted, the room of the hours kept', async ({
  page,
}) => {
  await openTimes(page, { running: true });
  const column = columns(page).first();
  await mark(page, column, 9);
  const phone = (page.viewportSize()?.width ?? 0) < 650;
  // On a phone the hours give way to what comes, for the card to end on the screen.
  const least = phone ? 0 : 20;

  const saved = await framesWhile(page, 'app-step-pager', () =>
    press(page, column.locator('button.save')),
  );
  await expect(pill(column, '9:00')).toHaveCount(1);
  expectSmooth(
    saved.map(({ card }) => card),
    least,
  );

  const deleted = await framesWhile(page, 'app-step-pager', () => press(page, remove(page)));
  await expect(column.locator('app-saved-pills')).toHaveCount(0);
  expectSmooth(
    deleted.map(({ card }) => card),
    least,
  );
});
