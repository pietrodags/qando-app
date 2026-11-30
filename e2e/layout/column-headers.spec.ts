// The headers of the columns of times, as the browser draws them in the wizard's times step: each
// as tall as the others whatever it says, and a range's ends with their month, day and weekday on
// the lines of a single day's, though in smaller letters, the "➔" between them level with their
// days. The wizard sends nothing before its last step, so nothing is stored.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';

/**
 * The times step with a column for 20 June and one for the range from 29 to 30 June, made with
 * the keyboard and saved.
 */
async function timesWithARange(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await stepsSettled(page);
  const focusedDay = currentStep(page).locator(
    'button[aria-pressed][aria-label*=" de junio"]:focus',
  );
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(focusedDay).toHaveCount(1, { timeout: 100 });
  }).toPass();
  for (const key of ['ArrowDown', 'ArrowDown', 'Shift+Enter']) await page.keyboard.press(key);
  await expect(
    currentStep(page).getByRole('status').filter({ hasText: 'Elige el último día del rango.' }),
  ).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await expect(focusedDay).toHaveAccessibleName(/^martes, 30 de junio/);
  await page.keyboard.press('Enter');
  await currentStep(page)
    .getByRole('button', { name: 'Guardar el rango del 29 de junio al 30 de junio' })
    .click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('switch', { name: 'Horario', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page).locator('app-wizard-times app-column-header')).toHaveCount(2);
  await stepsSettled(page);
}

const ROWS = ['month', 'day', 'weekday'] as const;

/**
 * A header's height, the middle of each of its lines of text below its top, end by end, and the
 * middle of a range's "➔" (`null` without one).
 */
interface Measured {
  readonly height: number;
  readonly ends: readonly Record<(typeof ROWS)[number], number>[];
  readonly arrow: number | null;
}

/** Each line's middle is its text's: the letters' own box, not the line they sit in. */
const measure = (header: Locator): Promise<Measured> =>
  header.evaluate((element, rows) => {
    const box = element.getBoundingClientRect();
    const middle = (text: Element): number => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const { top, bottom } = range.getBoundingClientRect();
      return (top + bottom) / 2 - box.top;
    };
    const arrow = element.querySelector('.arrow');
    return {
      height: box.height,
      arrow: arrow === null ? null : middle(arrow),
      ends: [...element.querySelectorAll('.stack')].map(
        (stack) =>
          Object.fromEntries(
            rows.map((row) => [row, middle(stack.querySelector(`.${row}`) ?? stack)]),
          ) as Record<(typeof rows)[number], number>,
      ),
    };
  }, ROWS);

test("a range's header is as tall as a day's, its ends' lines level with the day's", async ({
  page,
}) => {
  await timesWithARange(page);
  const headers = currentStep(page).locator('app-wizard-times app-column-header');
  const day = await measure(headers.nth(0));
  const range = await measure(headers.nth(1));

  // 76 px: room over and under the three lines of a day.
  expect.soft(day.height).toBeCloseTo(76, 0);
  expect.soft(range.height).toBeCloseTo(76, 0);
  expect(day.ends).toHaveLength(1);
  expect(range.ends).toHaveLength(2);
  for (const end of range.ends) {
    for (const row of ROWS) {
      expect.soft(Math.abs(end[row] - (day.ends[0]?.[row] ?? NaN)), row).toBeLessThanOrEqual(1);
    }
  }
  expect(day.arrow).toBeNull();
  expect
    .soft(Math.abs((range.arrow ?? NaN) - (range.ends[0]?.day ?? NaN)), 'arrow')
    .toBeLessThanOrEqual(0.5);
});
