// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, type Locator, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { columns, mark, onToTimes, rangeWithTheKeyboard } from './times-step.js';

test.use({ hasTouch: true });

async function box(piece: Locator) {
  const found = await piece.boundingBox();
  if (!found) throw new Error(`${piece.toString()} is not drawn`);
  return found;
}

test('The "+" is over the arrow forward as far with the hours as with the days, close to the trashes', async ({
  page,
}) => {
  const step = currentStep(page);
  const place = async () => {
    const plus = await box(step.locator('.adder svg'));
    const arrow = await box(step.getByRole('button', { name: 'Siguiente', exact: true }));
    return {
      over: arrow.y - (plus.y + plus.height),
      aside: arrow.x + arrow.width - (plus.x + plus.width),
      top: plus.y,
    };
  };
  await rangeWithTheKeyboard(page);
  await step.getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  const days = await place();

  await onToTimes(page, 2);
  await mark(page, columns(page).first(), 10);
  const hours = await place();

  expect(hours.over).toBeCloseTo(days.over, 0);
  expect(hours.aside).toBeCloseTo(days.aside, 0);
  const trash = await box(columns(page).first().locator('.clear-place svg'));
  expect(hours.top - (trash.y + trash.height)).toBeLessThan(days.over);
});

test('The "+" turns into a "−" while the "+" of the days and of the hours show', async ({
  page,
}) => {
  const step = currentStep(page);
  const upright = step.locator('.adder .upright');
  const height = async () => (await upright.boundingBox())?.height ?? 0;
  const turns = async () => {
    const plus = step.locator('.adder');
    expect(await height()).toBeGreaterThan(10);
    await plus.tap();
    await expect(step.locator('.save').first()).toBeVisible();
    await expect.poll(height).toBe(0);
    await plus.tap();
    await expect.poll(height).toBeGreaterThan(10);
  };
  await rangeWithTheKeyboard(page);
  await step.getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await turns();

  await onToTimes(page, 2);
  await mark(page, columns(page).first(), 10);
  await turns();
});
