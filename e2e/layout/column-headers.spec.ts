// The headers of the columns of times, as the browser draws them in the wizard's times step: each
// as tall as the others whatever it says, and a range's ends with their month, day and weekday on
// the lines of a single day's, though in smaller letters, the "➔" between them level with their
// days. The wizard sends nothing before its last step, so nothing is stored.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { onToTimes, rangeWithTheKeyboard, saveRange } from './times-step.js';

/**
 * The times step with a column for 20 June and one for the range from 29 to 30 June, made with
 * the keyboard and saved.
 */
async function timesWithARange(page: Page): Promise<void> {
  await rangeWithTheKeyboard(page);
  await saveRange(page).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await onToTimes(page, 2);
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
