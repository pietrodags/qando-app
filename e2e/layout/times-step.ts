import { expect, type Locator, type Page } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';

const DAYS = ['sábado, 20 de junio', 'domingo, 21 de junio', 'martes, 23 de junio'];

export async function openTimes(page: Page, { running = false } = {}): Promise<void> {
  await openDates(page, { running });
  for (const day of DAYS) {
    await currentStep(page).getByRole('button', { name: day, exact: true }).click();
  }
  await onToTimes(page, DAYS.length);
}

/**
 * From the dates step, with "Horario" still off, to the times step with `count` columns, once the
 * step before has folded away: the lists of hours are measured at the size they keep.
 */
export async function onToTimes(page: Page, count: number): Promise<void> {
  await currentStep(page).getByRole('switch', { name: 'Horario', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(columns(page)).toHaveCount(count);
  await stepsSettled(page);
}

/**
 * Goes through the wizard to the dates step, on June 2026, at 15 June 10:00. The clock stays there
 * unless `running` from then: the motion counts its time by the clock, so a clock that stays holds
 * whatever moves at its start.
 */
export async function openDates(page: Page, { running = false } = {}): Promise<void> {
  const now = new Date('2026-06-15T10:00:00+02:00');
  await (running ? page.clock.setSystemTime(now) : page.clock.setFixedTime(now));
  await page.goto('/new');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await stepsSettled(page);
}

/**
 * The dates step with the range from 29 to 30 June made with the keyboard, the focus on the 30th.
 */
export async function rangeWithTheKeyboard(page: Page, { running = false } = {}): Promise<void> {
  await openDates(page, { running });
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

const row = (column: Locator, hour: number): Locator =>
  column.locator('.row').filter({
    has: column.page().locator('button.time', { hasText: new RegExp(`^\\s*${String(hour)}\\s*:`) }),
  });

/** Marks an hour of a column with the keyboard: the same at every width, mouse or finger. */
export async function mark(page: Page, column: Locator, hour: number): Promise<void> {
  await row(column, hour).locator('button.time').focus();
  await page.keyboard.press('Enter');
}

export const pill = (column: Locator, time: string): Locator =>
  column.locator('app-saved-pills li.pill').filter({ hasText: time });

export async function save(page: Page, column: Locator, hour: number): Promise<void> {
  await mark(page, column, hour);
  await row(column, hour).locator('button.save').focus();
  await page.keyboard.press('Enter');
  await expect(pill(column, `${String(hour)}:00`)).toHaveCount(1);
}

export const saveRange = (page: Page): Locator =>
  currentStep(page).getByRole('button', {
    name: 'Guardar el rango del 29 de junio al 30 de junio',
  });

export const columns = (page: Page): Locator => currentStep(page).getByRole('group');
