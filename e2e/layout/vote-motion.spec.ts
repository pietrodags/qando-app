// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { expectSmooth, framesStepped, framesWhile, nextFrames, stepFrames } from './card-frames.js';

// With motion: it watches the card as it grows and shrinks.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const participationId = 'p'.repeat(22);
const eventApi = `**/api/public/events/${participationId}`;

interface Option {
  readonly id: string;
  readonly dates: object;
  readonly time: object | null;
}

function single(date: string, time: object | null = null): Option {
  return { id: randomUUID(), dates: { kind: 'single', date }, time };
}

function range(start: string, end: string): Option {
  return { id: randomUUID(), dates: { kind: 'range', start, end }, time: null };
}

function eventWith(options: readonly Option[]): object {
  return {
    title: 'Cena de verano',
    organizerName: 'Ana',
    note: null,
    deadline: '2026-12-20',
    timeZone: 'Europe/Madrid',
    anonymous: false,
    voterIdentity: 'named',
    state: 'open',
    options,
    confirmedOption: null,
  };
}

async function press(page: Page, button: Locator): Promise<void> {
  await button.focus();
  await page.keyboard.press('Enter');
}

async function openVote(page: Page, event: () => object): Promise<void> {
  await page.clock.setSystemTime(new Date('2026-06-01T12:00:00+02:00'));
  await page.route(eventApi, (route) => route.fulfill({ json: event() }));
  await page.goto(`/vote/${participationId}`);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
}

async function toDays(page: Page, event: () => object): Promise<void> {
  await openVote(page, event);
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await stepsSettled(page);
}

async function still(page: Page): Promise<void> {
  // A glide starts only with the render after the change that makes it.
  await nextFrames(page);
  const moving = currentStep(page).locator(
    ['.window', '.chips-box', '.chips-block', '.changed']
      .map((box) => `${box}[style*="height"]`)
      .join(', '),
  );
  await expect(moving).toHaveCount(0);
}

function isPhone(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) < 650;
}

test('the calendar grows smoothly into a month of more weeks, and shrinks into one of fewer', async ({
  page,
}) => {
  // July and September 2026 take five weeks from Monday, August six.
  const options = [single('2026-07-06'), single('2026-08-10'), single('2026-09-14')];
  await toDays(page, () => eventWith(options));
  const next = currentStep(page).getByRole('button', { name: 'Mes siguiente', exact: true });

  const longer = await framesWhile(page, '.nav', () => press(page, next));
  await expect(currentStep(page).locator('.calendar .month')).toHaveText('Agosto 2026');
  expectSmooth(
    longer.map(({ card }) => card),
    30,
  );
  expectSmooth(
    longer.map(({ under }) => under),
    30,
  );
  await still(page);

  const shorter = await framesWhile(page, '.nav', () => press(page, next));
  await expect(currentStep(page).locator('.calendar .month')).toHaveText('Septiembre 2026');
  expectSmooth(
    shorter.map(({ card }) => card),
    -30,
  );
  expect(shorter.at(-1)?.card).toBeCloseTo(longer[0]?.card ?? NaN, 0);
});

test('the chips under the calendar unfold with a month that has some, and fold with one that has none', async ({
  page,
}) => {
  test.skip(isPhone(page), 'A phone answers the chips in the modal of each day.');
  // June, July and September 2026 take five weeks from Monday: only the chips change the card.
  const options = [
    single('2026-06-15'),
    range('2026-07-07', '2026-07-10'),
    range('2026-07-08', '2026-07-11'),
    single('2026-09-14'),
  ];
  await toDays(page, () => eventWith(options));
  const next = currentStep(page).getByRole('button', { name: 'Mes siguiente', exact: true });

  const came = await framesWhile(page, '.nav', () => press(page, next));
  await expect(currentStep(page).locator('.chips .chip')).toHaveCount(2);
  expectSmooth(
    came.map(({ card }) => card),
    30,
  );
  await still(page);

  const gone = await framesWhile(page, '.nav', () => press(page, next));
  await expect(currentStep(page).locator('.calendar .month')).toHaveText('Septiembre 2026');
  expectSmooth(
    gone.map(({ card }) => card),
    -30,
  );
});

test('chips that change as they unfold glide on to their new room, with no jump as they end', async ({
  page,
}) => {
  test.skip(isPhone(page), 'A phone answers the chips in the modal of each day.');
  // July's two chips take a row, August's eight more.
  const options = [
    single('2026-06-15'),
    range('2026-07-07', '2026-07-10'),
    range('2026-07-08', '2026-07-11'),
    ...[3, 4, 5, 10, 11, 12, 17, 18].map((day) =>
      range(
        `2026-08-${String(day).padStart(2, '0')}`,
        `2026-08-${String(day + 3).padStart(2, '0')}`,
      ),
    ),
  ];
  await toDays(page, () => eventWith(options));
  const next = currentStep(page).getByRole('button', { name: 'Mes siguiente', exact: true });
  const chips = await currentStep(page).evaluateHandle(
    (card) => () => card.querySelector('.chips-block')?.getBoundingClientRect().height ?? 0,
  );

  const heights = await framesStepped(
    page,
    chips,
    async () => {
      await press(page, next);
      await stepFrames(page, 160);
      await press(page, next);
    },
    1000,
  );

  await expect(currentStep(page).locator('.chips .chip')).toHaveCount(8);
  const steps = heights.slice(1).map((height, place) => Math.abs(height - (heights[place] ?? 0)));
  expect(Math.max(...steps), JSON.stringify(heights.map(Math.round))).toBeLessThan(25);
  await still(page);
  expect(heights.at(-1)).toBeCloseTo(await chips.evaluate((height) => height()), 0);
});

test('chips closed as they glide fold from as tall as they are drawn', async ({ page }) => {
  test.skip(isPhone(page), 'A phone answers the chips in the modal of each day.');
  // July's two chips take a row, August's eight more; September has none.
  const options = [
    single('2026-06-15'),
    range('2026-07-07', '2026-07-10'),
    range('2026-07-08', '2026-07-11'),
    ...[3, 4, 5, 10, 11, 12, 17, 18].map((day) =>
      range(
        `2026-08-${String(day).padStart(2, '0')}`,
        `2026-08-${String(day + 3).padStart(2, '0')}`,
      ),
    ),
    single('2026-09-14'),
  ];
  await toDays(page, () => eventWith(options));
  const next = currentStep(page).getByRole('button', { name: 'Mes siguiente', exact: true });
  await press(page, next);
  await still(page);
  const chips = await currentStep(page).evaluateHandle(
    (card) => () => card.querySelector('.chips-block')?.getBoundingClientRect().height ?? 0,
  );

  const heights = await framesStepped(
    page,
    chips,
    async () => {
      await press(page, next);
      await stepFrames(page, 80);
      await press(page, next);
    },
    1000,
  );

  await expect(currentStep(page).locator('.calendar .month')).toHaveText('Septiembre 2026');
  const steps = heights.slice(1).map((height, place) => Math.abs(height - (heights[place] ?? 0)));
  expect(Math.max(...steps), JSON.stringify(heights.map(Math.round))).toBeLessThan(25);
  expect(heights.at(-1)).toBe(0);
});

test('a page of longer columns of times glides the card down to them, and the page before back up', async ({
  page,
}) => {
  const at = (hour: number): object => ({
    kind: 'single',
    at: `${String(hour).padStart(2, '0')}:00`,
  });
  // Four days of one time, then four of fourteen, which fold on every screen.
  const options = [
    ...['01', '02', '03', '04'].map((day) => single(`2026-07-${day}`, at(19))),
    ...['05', '06', '07', '08'].flatMap((day) =>
      Array.from({ length: 14 }, (_, hour) => single(`2026-07-${day}`, at(8 + hour))),
    ),
  ];
  await toDays(page, () => eventWith(options));
  await currentStep(page).getByRole('button', { name: 'Elegir las horas' }).click();
  await stepsSettled(page);
  const step = currentStep(page);

  const longer = await framesWhile(page, '.nav', () =>
    press(page, step.getByRole('button', { name: 'Días siguientes', exact: true })),
  );
  expectSmooth(
    longer.map(({ card }) => card),
    30,
  );
  await still(page);
  await expect(step.locator('.fold-arrow').first()).toBeVisible();

  const shorter = await framesWhile(page, '.nav', () =>
    press(page, step.getByRole('button', { name: 'Días anteriores', exact: true })),
  );
  expectSmooth(
    shorter.map(({ card }) => card),
    -30,
  );
  expect(shorter.at(-1)?.card).toBeCloseTo(longer[0]?.card ?? NaN, 0);
});

test('a quick vote refused as the options changed unfolds its notice on the welcome step', async ({
  page,
}) => {
  let shown = eventWith([single('2026-07-06')]);
  await openVote(page, () => shown);
  await page.route(`${eventApi}/participations`, async (route) => {
    shown = eventWith([single('2026-07-06')]);
    await route.fulfill({
      status: 409,
      json: { error: { code: 'OPTIONS_CHANGED', message: 'The options changed', details: [] } },
    });
  });
  const notice = currentStep(page).getByText('Las opciones han cambiado', { exact: false });

  const came = await framesWhile(page, '.choices', async () => {
    await page.getByRole('button', { name: 'Me adapto a lo que elija la mayoría…' }).click();
    await expect(notice).toBeAttached();
  });
  expectSmooth(
    came.map(({ under }) => under),
    30,
  );
});

test('a vote refused as the options changed unfolds its notice over the calendar', async ({
  page,
}) => {
  let shown = eventWith([single('2026-07-06')]);
  await toDays(page, () => shown);
  await page.route(`${eventApi}/participations`, async (route) => {
    shown = eventWith([single('2026-07-06')]);
    await route.fulfill({
      status: 409,
      json: { error: { code: 'OPTIONS_CHANGED', message: 'The options changed', details: [] } },
    });
  });
  await currentStep(page).getByRole('button', { name: 'Confirmar mis días' }).click();
  const notice = currentStep(page).getByText('Las opciones han cambiado', { exact: false });

  const came = await framesWhile(page, '.calendar', async () => {
    await page.getByRole('button', { name: 'Confirmar mi voto' }).click();
    await expect(notice).toBeAttached();
  });
  expectSmooth(
    came.map(({ under }) => under),
    30,
  );
});
