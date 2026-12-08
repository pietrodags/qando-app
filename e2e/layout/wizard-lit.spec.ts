// The wizard writes nothing to the database until "Crear" is pressed. `tokens.spec.ts` reads
// `--q-on-lit` on `--q-lit`; these read the colours each state of the wizard draws.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { day } from '../steps/dates-calendar.js';
import { currentStep } from '../steps/step-card.js';
import { expectReadable } from './screen-colours.js';
import { columns, openDates, openTimes, pill, save } from './times-step.js';

async function focusADay(page: Page): Promise<Locator> {
  const focusedDay = currentStep(page).locator(
    'button[aria-pressed][aria-label*=" de junio"]:focus',
  );
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(focusedDay).toHaveCount(1, { timeout: 100 });
  }).toPass();
  return focusedDay;
}

test('the day where a range begins reads at 4.5:1 on its green', async ({ page }) => {
  await openDates(page);
  await focusADay(page);
  await page.keyboard.press('Shift+Enter');
  const anchor = currentStep(page).locator('.day.drag-anchor');
  await expect(anchor).toHaveCount(1);
  await expectReadable(page, anchor);
});

test('a saved range of days under the mouse keeps its middle days faint, its ends at 4.5:1', async ({
  page,
}) => {
  await openDates(page);
  const focusedDay = await focusADay(page);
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

test('while a range is being made, a marked day under the mouse looks as it does without it', async ({
  page,
}) => {
  await openDates(page);
  const focusedDay = await focusADay(page);
  for (const key of ['ArrowDown', 'Shift+Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight']) {
    await page.keyboard.press(key);
  }
  await expect(focusedDay).toHaveAccessibleName(/^jueves, 25 de junio/);
  await page.keyboard.press('Enter');
  for (const key of ['ArrowRight', 'ArrowRight', 'Shift+Enter']) await page.keyboard.press(key);
  await expect(currentStep(page).locator('.making')).toHaveCount(1);

  for (const name of [/^lunes, 22 de junio/, /^martes, 23 de junio/]) {
    const day = currentStep(page).getByRole('button', { name });
    const look = () =>
      day.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.color, style.backgroundColor];
      });
    const before = await look();
    await day.hover();
    expect(await look()).toEqual(before);
  }
});

test('the marked day a drag of the mouse reaches keeps its teal, as when the keys reach it', async ({
  page,
}) => {
  await openDates(page);
  await day(page, '2026-06-22').click();
  const from = await day(page, '2026-06-18').boundingBox();
  const to = await day(page, '2026-06-22').boundingBox();
  await page.mouse.move((from?.x ?? NaN) + 10, (from?.y ?? NaN) + 10);
  await page.mouse.down();
  await page.mouse.move((to?.x ?? NaN) + 10, (to?.y ?? NaN) + 10, { steps: 10 });
  const reached = currentStep(page).locator('.day.drag-reached.marked');
  await expect(reached).toHaveCount(1);
  const teal = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--q-on-available)';
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  await expect(reached).toHaveCSS('color', teal);
});

test('the ends of a range of hours being drawn read at 4.5:1 on their green', async ({ page }) => {
  await openTimes(page);
  const column = columns(page).first();
  await column.locator('button.time', { hasText: /^\s*11\s*:/ }).focus();
  // Before the range grows, the hint's shadow falls on the top of the hour held.
  for (const key of ['Shift+Enter', 'ArrowDown', 'ArrowDown']) await page.keyboard.press(key);
  await expect(column.locator('.row.live')).toHaveCount(3);
  const ends = column.locator('.row.live:not(.between) button.time');
  await expect(ends).toHaveCount(2);
  for (const end of await ends.all()) {
    await expectReadable(page, end);
  }
});

test('a saved time under the mouse reads at 4.5:1 on its green', async ({ page }) => {
  await openTimes(page);
  const column = columns(page).first();
  await save(page, column, 11);
  const view = pill(column, '11:00').locator('button.pill-view');
  await view.hover();
  await expectReadable(page, view);
});

test('a saved time pinned by a click keeps its teal under the mouse, as when pinned by the keys', async ({
  page,
}) => {
  await openTimes(page);
  const column = columns(page).first();
  await save(page, column, 11);
  const view = pill(column, '11:00').locator('button.pill-view');
  await view.click();
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  const teal = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--q-on-available)';
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  await expect(view).toHaveCSS('color', teal);
});
