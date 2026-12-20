// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, type JSHandle, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { framesStepped } from './card-frames.js';
import { columns, openTimes } from './times-step.js';

// With motion: what leaves stays on the page while it fades.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const DAY = 'sábado, 20 de junio';

/** How long the frames are recorded for once pressed: the crossfade takes well under it. */
const RECORDED_MS = 600;

interface Look {
  /** Whether the column is open: its boxes are going. */
  readonly open: boolean;
  /** The "Editar" hint's opacity. */
  readonly edit: string;
  /** The background of the column's first box. */
  readonly block: string;
}

const dayList = (page: Page, day: string) =>
  currentStep(page).getByRole('list', { name: day, exact: true });

async function toSummary(page: Page): Promise<void> {
  await openTimes(page, { running: true });
  await columns(page)
    .first()
    .locator('button.time', { hasText: /^\s*9\s*:/ })
    .focus();
  await page.keyboard.press('Enter');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page).locator('app-wizard-summary')).toBeVisible();
  await stepsSettled(page);
}

/** The look of `day`'s boxes on the summary, while they are there: as they go too. */
async function lookOf(page: Page, day: string): Promise<JSHandle<() => Look | null>> {
  return dayList(page, day).evaluateHandle((list) => {
    const column = list.closest('.column');
    if (!column) throw new Error('No column');
    return (): Look | null => {
      const options = column.querySelector('.options');
      const edit = options?.querySelector('.edit');
      const block = options?.querySelector('.block');
      if (!edit || !block) return null;
      return {
        open: column.classList.contains('open'),
        edit: getComputedStyle(edit).opacity,
        block: getComputedStyle(block).backgroundColor,
      };
    };
  });
}

const lookNow = async (page: Page, day: string): Promise<Look | null> =>
  (await lookOf(page, day)).evaluate((look) => look());

interface Recording {
  /** The look the boxes were pressed with. */
  readonly pressed: Look;
  /** Their look in each frame drawn with the column open, until they are gone. */
  readonly going: Look[];
}

/** The look of `day`'s boxes from just before `press` until they are gone. */
async function framesWhile(
  page: Page,
  day: string,
  press: () => Promise<void>,
): Promise<Recording> {
  const look = await lookOf(page, day);
  const [pressed, ...after] = await framesStepped(page, look, press, RECORDED_MS);
  await expect(currentStep(page).locator('app-hour-column')).toHaveCount(1);
  if (!pressed) throw new Error('No boxes before the press');
  return { pressed, going: after.filter((frame): frame is Look => frame?.open === true) };
}

/** The background of a box that nothing points at: Sunday's, which has no time. */
const restingGreen = (page: Page): Promise<string> =>
  dayList(page, 'domingo, 21 de junio')
    .locator('.block')
    .first()
    .evaluate((block) => getComputedStyle(block).backgroundColor);

/** The boxes fade out with no hint over them and the one green `block`. */
function expectGoing(going: Look[], block: string): void {
  expect(going.length).toBeGreaterThan(5);
  for (const [place, look] of going.entries()) {
    expect(look, `frame ${String(place)}`).toEqual({ open: true, edit: '0', block });
  }
}

/** Pressed with the hint shown, the block changes green once, in the crossfade. */
function expectHintGone({ pressed, going }: Recording, resting: string): void {
  expect(pressed.edit).toBe('1');
  expect(pressed.block).not.toBe(resting);
  expectGoing(going, pressed.block);
}

async function showHintByKeys(page: Page): Promise<void> {
  await currentStep(page)
    .getByRole('button', { name: `Editar ${DAY}`, exact: true })
    .focus();
  // Shown by a key: the focus given by a script alone may not show it.
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await lookNow(page, DAY))?.edit).toBe('1');
}

test('a column opened by the mouse fades out with no "Editar" over the hours that come, wherever the pointer goes', async ({
  page,
}) => {
  await toSummary(page);
  const resting = await restingGreen(page);
  await dayList(page, DAY).hover();
  await expect.poll(async () => (await lookNow(page, DAY))?.edit).toBe('1');

  const recording = await framesWhile(page, DAY, async () => {
    await dayList(page, DAY).click();
    // Away at once: the clock held, the boxes have not started to fade.
    await page.mouse.move(1, 1);
  });

  expectHintGone(recording, resting);
});

test('a column opened from the keyboard fades out with no "Editar" over the hours that come', async ({
  page,
}) => {
  await toSummary(page);
  const resting = await restingGreen(page);
  await showHintByKeys(page);

  const recording = await framesWhile(page, DAY, () => page.keyboard.press('Enter'));

  expectHintGone(recording, resting);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a column opened by a finger keeps its green as it fades out', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'a computer has a mouse');
    await toSummary(page);
    const resting = await restingGreen(page);

    const { pressed, going } = await framesWhile(page, DAY, () => dayList(page, DAY).tap());

    expect(pressed.block).toBe(resting);
    expectGoing(going, resting);
  });

  test('a column opened from a keyboard fades out with no "Editar" over the hours that come', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'a computer has a mouse');
    await toSummary(page);
    const resting = await restingGreen(page);
    await showHintByKeys(page);

    const recording = await framesWhile(page, DAY, () => page.keyboard.press('Enter'));

    expectHintGone(recording, resting);
  });
});
