// The hint of a range of hours being made with the keyboard ("Elige la última hora del rango."),
// as the browser draws it above the hour that starts the range: a press on an hour under it goes
// to the hour, which ends the range. The wizard sends nothing before its last step, so nothing is
// stored.
import { expect, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { columns, openTimes } from './times-step.js';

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
