// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { expectReadable } from './screen-colours.js';
import { columns, openDates, openTimes } from './times-step.js';

test('the hint of a range of hours lets a click through to the hour under it', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop and its mouse');
  await openTimes(page);
  const column = columns(page).first();
  await column.locator('button.time', { hasText: /^\s*11\s*:/ }).focus();
  await page.keyboard.press('Shift+Enter');
  const hint = currentStep(page).locator('app-tooltip', {
    hasText: 'Elige la última hora del rango.',
  });
  await expect(hint).toBeVisible();
  const nine = await column.locator('button.time', { hasText: /^\s*9\s*:/ }).boundingBox();
  if (!nine) throw new Error('9:00 is not drawn');
  const hintBox = await hint.boundingBox();
  if (!hintBox) throw new Error('The hint is not drawn');
  const middle = { x: nine.x + nine.width / 2, y: nine.y + nine.height / 2 };
  // The press lands on the hint: the hour is under it.
  expect(middle.y).toBeGreaterThanOrEqual(hintBox.y);
  expect(middle.y).toBeLessThanOrEqual(hintBox.y + hintBox.height);

  await page.mouse.click(middle.x, middle.y);

  await expect(
    currentStep(page).getByRole('button', { name: /^Guardar el rango de 0?9:00 a 11:00$/ }),
  ).toHaveCount(1);
});

test('a saved range of days under the mouse keeps its middle days faint, its ends at 4.5:1', async ({
  page,
}) => {
  await openDates(page);
  const focusedDay = currentStep(page).locator(
    'button[aria-pressed][aria-label*=" de junio"]:focus',
  );
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(focusedDay).toHaveCount(1, { timeout: 100 });
  }).toPass();
  for (const key of ['ArrowDown', 'Shift+Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight']) {
    await page.keyboard.press(key);
  }
  await expect(focusedDay).toHaveAccessibleName(/^jueves, 25 de junio/);
  await page.keyboard.press('Enter');
  await currentStep(page)
    .getByRole('button', { name: 'Guardar el rango del 22 de junio al 25 de junio' })
    .click();

  await currentStep(page)
    .getByRole('button', { name: /^lunes, 22 de junio/ })
    .hover();
  const middles = currentStep(page).locator('.day.lit.middle');
  await expect(middles).toHaveCount(2);
  const faint = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--q-on-range-middle)';
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  for (const day of await middles.all()) {
    await expect(day).toHaveCSS('color', faint);
  }
  const ends = currentStep(page).locator('.day.lit:not(.middle)');
  await expect(ends).toHaveCount(2);
  for (const day of await ends.all()) {
    await expectReadable(page, day);
  }
});
