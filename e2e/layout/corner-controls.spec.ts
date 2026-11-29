// The "+" on the corner of a range in the dates step and the "−" on the corner of a saved time, as
// the browser lets the keyboard and the mouse reach them: the one the keyboard goes to next is in
// the Tab order both ways, shown or not, and while not shown the mouse finds what is under it. The
// wizard sends nothing before its last step, so nothing is stored.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { columns, openTimes } from './times-step.js';

/** The dates step with the range from 29 to 30 June made with the keyboard, the focus on the 30th. */
async function rangeWithTheKeyboard(page: Page): Promise<void> {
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
  // The focus goes to the next day once it is drawn: the range ends there, not on the day before.
  await page.keyboard.press('ArrowRight');
  await expect(focusedDay).toHaveAccessibleName(/^martes, 30 de junio/);
  await page.keyboard.press('Enter');
  await expect(saveRange(page)).toHaveCount(1);
}

const saveRange = (page: Page): Locator =>
  currentStep(page).getByRole('button', {
    name: 'Guardar el rango del 29 de junio al 30 de junio',
  });

/** Saves the hours of the first column with the keyboard, each a pill under it. */
async function savedTimes(page: Page, hours: readonly number[]): Promise<Locator> {
  await openTimes(page);
  const column = columns(page).first();
  for (const hour of hours) {
    const row = column.locator('.row').filter({
      has: page.locator('button.time', { hasText: new RegExp(`^\\s*${String(hour)}\\s*:`) }),
    });
    await row.locator('button.time').focus();
    await page.keyboard.press('Enter');
    await row.locator('button.save').focus();
    await page.keyboard.press('Enter');
  }
  await expect(column.locator('app-saved-pills li.pill')).toHaveCount(hours.length);
  return column;
}

/** Whether the mouse, at the middle of `control`, would find it there. */
const takesTheMouse = (control: Locator): Promise<boolean> =>
  control.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const found = document.elementFromPoint(left + width / 2, top + height / 2);
    return found !== null && element.contains(found);
  });

test('Shift+Tab from what follows the "+" of a range comes back to it, then to its day', async ({
  page,
}) => {
  await rangeWithTheKeyboard(page);
  await page.keyboard.press('Tab');
  await expect(saveRange(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(saveRange(page)).not.toBeFocused();
  // Once it has faded out: while it fades it is still there to come back to.
  await expect(currentStep(page).locator('button.save.reachable')).toHaveCSS('opacity', '0');

  await page.keyboard.press('Shift+Tab');
  await expect(saveRange(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(currentStep(page).locator('button[aria-pressed]:focus')).toHaveAccessibleName(
    /^martes, 30 de junio/,
  );
});

test('the "+" of a range, not shown, lets the mouse find what is under it', async ({ page }) => {
  await rangeWithTheKeyboard(page);
  await page.locator('body').click({ position: { x: 1, y: 1 } });

  await expect(saveRange(page)).toHaveCSS('opacity', '0');
  expect(await takesTheMouse(saveRange(page))).toBe(false);
});

test('Shift+Tab from a saved time comes back to the "−" of the time before it', async ({
  page,
}) => {
  const column = await savedTimes(page, [9, 10]);
  const pills = column.locator('app-saved-pills li.pill');
  const first = pills.nth(0);
  const second = pills.nth(1);

  await second.locator('button.pill-view').focus();
  await page.keyboard.press('Shift+Tab');

  await expect(first.locator('button.remove')).toBeFocused();
});

test('the "−" of a saved time, not shown, lets the mouse find what is under it', async ({
  page,
}) => {
  const column = await savedTimes(page, [9]);
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  const remove = column.locator('app-saved-pills button.remove');

  await expect(remove).toHaveCSS('opacity', '0');
  expect(await takesTheMouse(remove)).toBe(false);
});
