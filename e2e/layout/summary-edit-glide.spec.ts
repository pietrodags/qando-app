// A column of the wizard's summary opened to correct it, as the browser draws it, at each width:
// the card glides as a whole from its height to the new one while the column's boxes and its hours
// take each other's place, also when one column's edit gives way to another's (a column that
// glided on its own would make the card dip and come back up). Clipped only below its bottom edge,
// which the step's round arrows ride with their shadows, as far above it in every frame as when
// the card is still, and on a touch screen the row of the "+" button over them with them. The wizard sends nothing before its last
// step, so nothing is stored.
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { columns, openTimes } from './times-step.js';

// With motion: it watches the card as it glides.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** How long the frames are recorded for: the glide takes 0.4 s, and the press a moment. */
const RECORDED_MS = 1000;

/** A frame drawn while the box that holds the summary glides. */
interface Frame {
  /** How tall the box is drawn. */
  readonly height: number;
  /** The bottom edge of what the box shows: its own, moved down by its clip's bottom inset. */
  readonly shown: number;
  /** The lowest the step's round arrows reach, with their shadows. */
  readonly arrows: number;
  /** How far above the box's bottom edge the step's round arrows end, without their shadows. */
  readonly above: number;
  /** How far above the arrows the row of the "+" button ends, while it is there. */
  readonly offer: number | null;
}

/**
 * What the recording ends with: every frame the box glided in, its height before and once still,
 * how far above its bottom edge the arrows end once still, and the row of the "+" button above
 * them.
 */
interface Recording {
  readonly frames: Frame[];
  readonly before: number;
  readonly after: number;
  readonly above: number;
  readonly offer: number | null;
}

/** The list of a day's boxes on the summary, which a press opens to correct it. */
const dayList = (page: Page, day: string) =>
  currentStep(page).getByRole('list', { name: day, exact: true });

/**
 * Every frame drawn from just before `press` until well after the glide has ended in which the
 * box that holds the summary is clipped, as it is only while it glides.
 */
async function framesWhile(page: Page, press: () => Promise<void>): Promise<Recording> {
  const recording = currentStep(page).evaluate(
    (card, ms) =>
      new Promise<Recording>((resolve, reject) => {
        const frames: Frame[] = [];
        const start = performance.now();
        const box = card.querySelector('app-wizard-summary')?.parentElement;
        if (!box) {
          reject(new Error('No box'));
          return;
        }
        const before = box.getBoundingClientRect().height;
        const arrows = (): Element[] => [...card.querySelectorAll('app-step-pager .arrow')];
        /** How far above the box's bottom edge the arrows end, without their shadows. */
        const above = (): number =>
          box.getBoundingClientRect().bottom -
          Math.max(...arrows().map((arrow) => arrow.getBoundingClientRect().bottom));
        const offer = (): number | null => {
          const row = card.querySelector('app-save-offer');
          return row === null
            ? null
            : Math.min(...arrows().map((arrow) => arrow.getBoundingClientRect().top)) -
                row.getBoundingClientRect().bottom;
        };
        /** How far below its box a shadow reaches: its offset, blur and spread, if it is outside. */
        const below = (shadow: string): number => {
          if (shadow.includes('inset')) return 0;
          const [, y = 0, blur = 0, spread = 0] = (shadow.match(/-?[\d.]+px/g) ?? []).map(
            parseFloat,
          );
          return Math.max(0, y + blur + spread);
        };
        const frame = (): void => {
          const clip = getComputedStyle(box).clipPath;
          if (clip.startsWith('inset(')) {
            // `inset()` as computed: one to four lengths, the third (or the first) the bottom's.
            const insets = (clip.match(/-?[\d.]+px/g) ?? []).map(parseFloat);
            const bottom = insets.length >= 3 ? insets[2] : insets[0];
            const { height, bottom: edge } = box.getBoundingClientRect();
            frames.push({
              height,
              shown: edge - (bottom ?? NaN),
              above: above(),
              offer: offer(),
              arrows: Math.max(
                ...arrows().map(
                  (arrow) =>
                    arrow.getBoundingClientRect().bottom +
                    Math.max(
                      0,
                      ...getComputedStyle(arrow)
                        .boxShadow.split(/,(?![^(]*\))/)
                        .map(below),
                    ),
                ),
              ),
            });
          }
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else {
            const after = box.getBoundingClientRect().height;
            resolve({ frames, before, after, above: above(), offer: offer() });
          }
        };
        requestAnimationFrame(frame);
      }),
    RECORDED_MS,
  );
  await press();
  const recorded = await recording;
  await still(page);
  return recorded;
}

/** The steps have settled, and the box that holds the summary glides no more. */
async function still(page: Page): Promise<void> {
  await stepsSettled(page);
  await expect
    .poll(() =>
      currentStep(page)
        .locator('app-wizard-summary')
        .evaluate((summary) => getComputedStyle(summary.parentElement ?? summary).clipPath),
    )
    .toBe('none');
}

/**
 * The frames glide one way, from the height before to the one after, never past either, with the
 * arrows as far above the bottom edge as once still.
 */
function expectGlide({ frames, before, after, above: still, offer: row }: Recording): void {
  // Seen while it glides, over more than a few frames.
  expect(frames.length).toBeGreaterThan(5);
  const low = Math.min(before, after) - 0.5;
  const high = Math.max(before, after) + 0.5;
  let last = before;
  for (const [place, { height, shown, arrows, above, offer }] of frames.entries()) {
    const at = `frame ${String(place)}`;
    expect(height, at).toBeGreaterThanOrEqual(low);
    expect(height, at).toBeLessThanOrEqual(high);
    // Never back towards where it came from.
    expect((height - last) * Math.sign(after - before), at).toBeGreaterThanOrEqual(-0.5);
    last = height;
    expect(shown, at).toBeGreaterThanOrEqual(arrows - 0.5);
    // The arrows ride the bottom edge: never apart from it, not even for a frame.
    expect(Math.abs(above - still), at).toBeLessThanOrEqual(0.5);
    // The row of the "+" button travels with them.
    if (row !== null) expect(Math.abs((offer ?? NaN) - row), at).toBeLessThanOrEqual(0.5);
  }
}

/** On to the summary of the times, a time marked on the first day, once it is still. */
async function toSummary(page: Page): Promise<void> {
  await openTimes(page, { running: true });
  await columns(page)
    .first()
    .locator('button.time', { hasText: /^\s*9\s*:/ })
    .focus();
  await page.keyboard.press('Enter');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page).locator('app-wizard-summary')).toBeVisible();
  await still(page);
}

test('a column opened to correct it, and another after it, glide the card as a whole', async ({
  page,
}) => {
  await toSummary(page);

  const opening = await framesWhile(page, () => dayList(page, 'sábado, 20 de junio').click());
  await expect(currentStep(page).locator('app-hour-column')).toHaveCount(1);
  expect(opening.after).toBeGreaterThan(opening.before + 10);
  expectGlide(opening);

  // From one column's edit to another's: the first closes as the second opens.
  const moving = await framesWhile(page, () => dayList(page, 'domingo, 21 de junio').click());
  await expect(currentStep(page).locator('app-hour-column')).toHaveCount(1);
  expectGlide(moving);

  const closing = await framesWhile(page, () =>
    currentStep(page).getByRole('button', { name: 'Listo', exact: true }).click(),
  );
  await expect(currentStep(page).locator('app-hour-column')).toHaveCount(0);
  expect(closing.after).toBeLessThan(closing.before - 10);
  expectGlide(closing);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('the row of the "+" button over the arrows glides with them as a column opens', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'a computer has a mouse');
    await toSummary(page);

    const opening = await framesWhile(page, () => dayList(page, 'sábado, 20 de junio').click());

    await expect(currentStep(page).locator('app-save-offer')).toHaveCount(1);
    expect(opening.offer).not.toBeNull();
    expectGlide(opening);
  });
});
