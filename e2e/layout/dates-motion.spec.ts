// The wizard writes nothing to the database until "Crear" is pressed; the management page's API is
// answered here.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { expectSmooth, framesWhile, nextFrames } from './card-frames.js';
import { openDates } from './times-step.js';

// With motion: it watches the card as it grows and shrinks.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const UNCLEAR_READING = {
  options: [{ dates: { kind: 'single', date: '2026-06-19' }, time: null }],
  questions: [],
  notices: [{ kind: 'unclear' }],
  timesLeftOut: [],
  questionsNotAsked: [],
};

const event = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [{ id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null }],
  confirmedOption: null,
  // Without votes: the options can be edited.
  voters: 0,
  recommendedOptionIds: [],
  participationId: 'k'.repeat(22),
  resultsId: 'r'.repeat(22),
  emails: [],
};

async function press(page: Page, button: Locator): Promise<void> {
  await button.focus();
  await page.keyboard.press('Enter');
}

/** Once the days have stopped sliding and gliding, and what a reading tells unfolding. */
async function still(page: Page): Promise<void> {
  // A glide starts only with the render after the change that makes it.
  await nextFrames(page);
  const moving = currentStep(page).locator(
    '.strip.gliding, .window[style*="height"], .told app-notice-box[style*="height"]',
  );
  await expect(moving).toHaveCount(0);
}

async function toMonth(page: Page, name: string): Promise<void> {
  const title = currentStep(page).locator('.calendar .month');
  const next = currentStep(page).getByRole('button', { name: 'Mes siguiente', exact: true });
  for (let pressed = 0; pressed < 12 && (await title.textContent())?.trim() !== name; pressed++) {
    await press(page, next);
    await still(page);
  }
  await expect(title).toHaveText(name);
}

/** From July, its five weeks, into August, six, and on into September, five again. */
async function expectWeeksGlide(page: Page): Promise<void> {
  await toMonth(page, 'Julio 2026');
  const next = currentStep(page).getByRole('button', { name: 'Mes siguiente', exact: true });

  const longer = await framesWhile(page, '.under-calendar', () => press(page, next));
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

  const shorter = await framesWhile(page, '.under-calendar', () => press(page, next));
  await expect(currentStep(page).locator('.calendar .month')).toHaveText('Septiembre 2026');
  expectSmooth(
    shorter.map(({ card }) => card),
    -30,
  );
  expect(shorter.at(-1)?.card).toBeCloseTo(longer[0]?.card ?? NaN, 0);
}

test('the calendar grows smoothly into a month of more weeks, and shrinks into one of fewer', async ({
  page,
}) => {
  await openDates(page, { running: true });

  await expectWeeksGlide(page);
});

test('the days a month of more weeks brings show down to the calendar’s edge as it grows, not cut at theirs nor past it', async ({
  page,
}) => {
  await openDates(page, { running: true });
  await toMonth(page, 'Julio 2026');
  const step = currentStep(page);
  const recording = step.locator('.calendar').evaluate(
    (calendar) =>
      new Promise<{ uncovering: number; shown: number; past: number }>((resolve) => {
        const grid = calendar.querySelector('.weeks .grid:not(.glimpse)');
        const monday = calendar.querySelector('.weekday');
        let uncovering = 0;
        let shown = 0;
        let past = 0;
        const start = performance.now();
        const frame = (): void => {
          const edge = calendar.getBoundingClientRect().bottom;
          if (grid && monday && grid.getBoundingClientRect().bottom > edge) {
            uncovering += 1;
            const { left, width } = monday.getBoundingClientRect();
            // Just above and just below the card's bottom edge, on the first column: where 31 August comes.
            const point = document.elementFromPoint(left + width / 2, edge - 3);
            if (point?.closest('.strip')) shown += 1;
            if (document.elementFromPoint(left + width / 2, edge + 3)?.closest('.strip')) past += 1;
          }
          if (performance.now() - start < 1200) requestAnimationFrame(frame);
          else resolve({ uncovering, shown, past });
        };
        requestAnimationFrame(frame);
      }),
  );
  await press(page, step.getByRole('button', { name: 'Mes siguiente', exact: true }));
  const { uncovering, shown, past } = await recording;

  expect(uncovering).toBeGreaterThan(3);
  expect(shown).toBe(uncovering);
  expect(past).toBe(0);
});

test("the options editor's calendar grows and shrinks smoothly with the weeks of its months", async ({
  page,
}) => {
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00Z'));
  await page.route(`**/api/events/${event.participationId}`, (route) =>
    route.fulfill({ json: event }),
  );
  await page.goto(`/manage/${event.participationId}#t=${'T'.repeat(22)}`);
  await page.getByRole('button', { name: 'Elige la fecha final', exact: true }).click();
  await page.getByRole('link', { name: 'Editar opciones' }).click();
  await stepsSettled(page);

  await expectWeeksGlide(page);
});

test('what a reading tells unfolds over the calendar, and folds as it is closed', async ({
  page,
}) => {
  await page.route('**/api/date-interpretations', (route) =>
    route.fulfill({ json: UNCLEAR_READING }),
  );
  await openDates(page, { running: true });
  const step = currentStep(page);
  await step.getByRole('button', { name: 'Generar fechas con IA', exact: true }).click();
  await step.getByRole('textbox').fill('el viernes');
  const told = step.locator('.told app-notice-box');

  const came = await framesWhile(page, '.place', async () => {
    await step.getByRole('button', { name: 'Generar fechas', exact: true }).click();
    await expect(told).toHaveCount(1);
  });
  expectSmooth(
    came.map(({ under }) => under),
    30,
  );
  await still(page);

  const gone = await framesWhile(page, '.place', () =>
    press(page, step.getByRole('button', { name: 'Cerrar aviso', exact: true })),
  );
  await expect(told).toHaveCount(0);
  expectSmooth(
    gone.map(({ under }) => under),
    -30,
  );
});
