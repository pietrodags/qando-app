// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import {
  columns,
  mark,
  onToTimes,
  openDates,
  openTimes,
  pill,
  rangeWithTheKeyboard,
  save,
  saveRange,
} from './times-step.js';

// With motion: it watches the card as it grows and shrinks.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** How long the frames are recorded for once the motion may start: it takes 0.4 s. */
const RECORDED_MS = 1200;

const TELLING_PX = 8;

interface Frame {
  readonly card: number;
  /** How far down the card what is under the saved times or ranges starts. */
  readonly under: number;
  readonly at: number;
}

async function framesWhile(page: Page, under: string, act: () => Promise<void>): Promise<Frame[]> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now);
  // The engine reads the clock once a frame.
  await nextFrames(page);
  const recording = currentStep(page).evaluate(
    (card, { ms, selector, held }) =>
      new Promise<Frame[]>((resolve, reject) => {
        const frames: Frame[] = [];
        let released = NaN;
        const frame = (): void => {
          const below = card.querySelector(selector);
          if (!below) {
            reject(new Error(`No ${selector}`));
            return;
          }
          const { top, height } = card.getBoundingClientRect();
          frames.push({
            card: height,
            under: below.getBoundingClientRect().top - top,
            at: Date.now(),
          });
          if (Number.isNaN(released) && Date.now() !== held) released = performance.now();
          if (performance.now() - released > ms) resolve(frames);
          else requestAnimationFrame(frame);
        };
        // As it is before the press, whose frame may be the next one.
        frame();
      }),
    { ms: RECORDED_MS, selector: under, held: now },
  );
  await act();
  await nextFrames(page);
  await page.clock.setSystemTime(now);
  const frames = await recording;
  // Held at its start by the clock, the motion has not yet taken the card anywhere.
  const held = frames.filter(({ at }) => at === now);
  expect(held.length).toBeGreaterThan(5);
  for (const { card } of held) expect(card).toBeCloseTo(held[0]?.card ?? NaN, 0);
  return frames;
}

async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame += 1) await new Promise(requestAnimationFrame);
  });
}

/**
 * From the first frame to the last, at least `least` away (that way: shorter when negative, either
 * when 0), never back nor past the end, and drawn at more than a few places between them (too close
 * to tell under `TELLING_PX`).
 */
function expectSmooth(lengths: readonly number[], least: number): void {
  const first = lengths[0] ?? NaN;
  const last = lengths.at(-1) ?? NaN;
  const way = Math.sign(last - first);
  expect((last - first) * Math.sign(least)).toBeGreaterThanOrEqual(Math.abs(least));
  for (const [place, length] of lengths.entries()) {
    if (way === 0) expect(Math.abs(length - first), `frame ${String(place)}`).toBeLessThan(1);
    const before = lengths[place - 1] ?? first;
    expect((length - before) * way, `frame ${String(place)}`).toBeGreaterThan(-1);
    expect((last - length) * way, `frame ${String(place)}`).toBeGreaterThan(-1);
  }
  if (Math.abs(last - first) < TELLING_PX) return;
  const between = lengths.filter(
    (length) => (length - first) * way > 1 && (last - length) * way > 1,
  );
  expect(new Set(between.map(Math.round)).size).toBeGreaterThan(5);
}

/** Once the step's boxes glide no more. */
async function still(page: Page): Promise<void> {
  // A glide starts only with the render after the change that makes it.
  await nextFrames(page);
  const boxes = currentStep(page).locator('.saved-box, .lists-box, .clear-box, .over-arrows');
  await expect(boxes.and(page.locator('[style*="height"]'))).toHaveCount(0);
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
    -50,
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
    -least,
  );
});

test('The card shrinks smoothly as the fifth time of a column is deleted, and with it the arrows of the list', async ({
  page,
}) => {
  await openTimes(page, { running: true });
  const column = columns(page).first();
  for (const hour of [9, 10, 11, 12, 13]) await save(page, column, hour);
  await expect(column.locator('app-saved-pills .fold')).toHaveCount(2);
  await still(page);

  const deleted = await framesWhile(page, 'app-step-pager', () =>
    press(page, remove(page).first()),
  );
  await expect(column.locator('app-saved-pills .fold')).toHaveCount(0);
  expectSmooth(
    deleted.map(({ card }) => card),
    // On a phone the hours may take the room that the arrows leave.
    (page.viewportSize()?.width ?? 0) < 650 ? 0 : -20,
  );
});

test('On a phone the card moves smoothly as the hours of every day take a row back with a time deleted', async ({
  page,
}) => {
  const { width } = page.viewportSize() ?? { width: 0 };
  test.skip(width >= 650, 'only on a phone the hours give rows up');
  // As tall as this, the third time of the second day takes the row.
  await page.setViewportSize({ width, height: 770 });
  await openTimes(page, { running: true });
  const [one, two] = [columns(page).first(), columns(page).nth(1)];
  for (const hour of [9, 10]) await save(page, one, hour);
  for (const hour of [9, 10, 11]) await save(page, two, hour);
  await still(page);

  const deleted = await framesWhile(page, 'app-step-pager', () =>
    press(page, two.locator('app-saved-pills .remove').last()),
  );
  expectSmooth(
    deleted.map(({ card }) => card),
    0,
  );
});

test('On a short phone the card grows smoothly as the trash comes with the first time of a column, and shrinks as it goes', async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) >= 650,
    'only a phone may have no room for the trash',
  );
  await page.setViewportSize({ width: 380, height: 560 });
  await openTimes(page, { running: true });
  const column = columns(page).first();
  await expect(currentStep(page).locator('app-hour-column.kept')).toHaveCount(0);

  for (const trashes of [1, 0]) {
    const frames = await framesWhile(page, 'app-step-pager', () => mark(page, column, 9));
    await expect(column.locator('app-ask-first-button')).toHaveCount(trashes);
    expectSmooth(
      frames.map(({ card }) => card),
      trashes === 1 ? 30 : -30,
    );
  }
});

test('The card grows smoothly as a column’s trash asks before it clears, and shrinks back with "No"', async ({
  page,
}) => {
  await openTimes(page, { running: true });
  const column = columns(page).first();
  await mark(page, column, 9);
  await still(page);
  // On a phone the hours may give the question the room it takes.
  const least = (page.viewportSize()?.width ?? 0) < 650 ? 0 : 12;

  const asked = await framesWhile(page, 'app-step-pager', () =>
    press(page, column.getByRole('button', { name: 'Limpiar horarios' })),
  );
  await expect(column.getByRole('group', { name: '¿Borrar?' })).toBeVisible();
  expectSmooth(
    asked.map(({ card }) => card),
    least,
  );
  expectSmooth(
    asked.map(({ under }) => under),
    least,
  );

  const kept = await framesWhile(page, 'app-step-pager', () =>
    press(page, column.getByRole('button', { name: 'No', exact: true })),
  );
  await expect(column.getByRole('group', { name: '¿Borrar?' })).toHaveCount(0);
  expectSmooth(
    kept.map(({ card }) => card),
    -least,
  );
  expect(kept.at(-1)?.card).toBeCloseTo(asked[0]?.card ?? NaN, 0);
});

/** In the times, with 48 days and `hours` marked on the first: 50 options with three of them. */
async function openManyTimes(page: Page, hours: readonly number[]): Promise<Locator> {
  await openDates(page, { running: true });
  for (let place = 0; place < 48; place += 1) {
    const date = new Date(Date.UTC(2026, 5, 16 + place)).toISOString().slice(0, 10);
    if (date.endsWith('-01')) await page.getByRole('button', { name: 'Mes siguiente' }).click();
    await currentStep(page).locator(`[data-date="${date}"]`).click();
  }
  await onToTimes(page, 48);
  const column = columns(page).first();
  for (const hour of hours) await mark(page, column, hour);
  return column;
}

const optionsCounter = (page: Page): Locator =>
  currentStep(page).locator('app-option-counter .counter');

test('The card moves smoothly as the options’ counter comes with a time marked and goes', async ({
  page,
}) => {
  const { width } = page.viewportSize() ?? { width: 0 };
  // On a phone as tall as this, the hours give a row up to the counter.
  await page.setViewportSize({ width, height: width < 650 ? 700 : 800 });
  const column = await openManyTimes(page, [9, 10]);
  await still(page);

  for (const counters of [1, 0]) {
    const frames = await framesWhile(page, 'app-step-pager', () => mark(page, column, 11));
    await expect(optionsCounter(page)).toHaveCount(counters);
    expectSmooth(
      frames.map(({ card }) => card),
      0,
    );
  }
});

test('The card shrinks smoothly as the options’ counter goes with a time deleted', async ({
  page,
}) => {
  const column = await openManyTimes(page, []);
  for (const hour of [9, 10, 11]) await save(page, column, hour);
  await expect(optionsCounter(page)).toHaveText('50 de 60 opciones');
  await still(page);

  const deleted = await framesWhile(page, 'app-step-pager', () =>
    press(page, remove(page).first()),
  );
  await expect(optionsCounter(page)).toHaveCount(0);
  expectSmooth(
    deleted.map(({ card }) => card),
    (page.viewportSize()?.width ?? 0) < 650 ? 0 : -50,
  );
});

async function scrollsWhilePressed(page: Page, button: Locator): Promise<number[]> {
  const { width } = page.viewportSize() ?? { width: 0 };
  await page.setViewportSize({ width, height: 520 });
  await button.evaluate((element: HTMLElement) => {
    element.focus({ preventScroll: true });
  });
  await still(page);
  await page.evaluate(async () => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    // The app learns of a scroll by its event, which comes with the next frame.
    for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  });
  const recording = page.evaluate(
    (ms) =>
      new Promise<number[]>((resolve) => {
        const scrolls: number[] = [];
        const start = performance.now();
        const frame = (): void => {
          scrolls.push(window.scrollY);
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else resolve(scrolls);
        };
        frame();
      }),
    RECORDED_MS,
  );
  await page.keyboard.press('Enter');
  return recording;
}

test('A page scrolled to its end goes down little by little as the card shrinks, its ranges gone', async ({
  page,
}) => {
  await rangeWithTheKeyboard(page, { running: true });
  await press(page, saveRange(page));
  await expect(currentStep(page).locator('app-saved-pills li.pill')).toHaveCount(1);

  expectSmooth(await scrollsWhilePressed(page, remove(page)), -50);
});

test('A page scrolled to its end goes down little by little as the card shrinks, a time gone', async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) < 650, 'a phone keeps the card on the screen');
  await openTimes(page, { running: true });
  const column = columns(page).first();
  for (const hour of [9, 10, 11]) await save(page, column, hour);

  expectSmooth(await scrollsWhilePressed(page, remove(page).first()), -20);
});
