// The wizard writes nothing to the database until "Crear" is pressed. `tokens.spec.ts` reads
// `--q-on-lit` on `--q-lit`; these read the colours each state of the wizard draws, and how they
// fade.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { day } from '../steps/dates-calendar.js';
import { currentStep } from '../steps/step-card.js';
import { fadesOf, fadesOnPress, holdFades, stillAll } from './held-fades.js';
import { expectReadable } from './screen-colours.js';
import { columns, openDates, openTimes, pill, save, saveRange } from './times-step.js';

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

test('a range of days under the mouse keeps its middle days faint, its ends at 4.5:1', async ({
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

test.describe('fading', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  async function drag(page: Page, first: string, last: string): Promise<void> {
    const from = await day(page, first).boundingBox();
    const to = await day(page, last).boundingBox();
    await page.mouse.move((from?.x ?? NaN) + 10, (from?.y ?? NaN) + 10);
    await page.mouse.down();
    await page.mouse.move((to?.x ?? NaN) + 10, (to?.y ?? NaN) + 10, { steps: 10 });
  }

  test('a range of days released keeps the outlines of its days as their band comes: they are never bare', async ({
    page,
  }) => {
    await openDates(page, { running: true });
    await drag(page, '2026-06-17', '2026-06-19');
    const way = day(page, '2026-06-18');
    const outline = () => way.evaluate((element) => getComputedStyle(element).boxShadow);
    await expect(way).toHaveClass(/\bdrag-way\b/);
    const drawn = await outline();

    await page.mouse.up();
    await holdFades(way, 0);

    expect(await outline()).toBe(drawn);
  });

  test('a day that a drag goes back from loses its outline at once', async ({ page }) => {
    await openDates(page, { running: true });
    await drag(page, '2026-06-16', '2026-06-19');
    const left = day(page, '2026-06-18');
    await expect(left).toHaveClass(/\bdrag-way\b/);
    const back = await day(page, '2026-06-17').boundingBox();

    await page.mouse.move((back?.x ?? NaN) + 10, (back?.y ?? NaN) + 10);

    await expect(left).not.toHaveClass(/\bdrag-/);
    expect(await fadesOf(left)).not.toContain('box-shadow');
  });

  test('a range of days saved turns into its shadow at once: no piece of its band is left behind', async ({
    page,
  }) => {
    await openDates(page, { running: true });
    await drag(page, '2026-06-29', '2026-06-30');
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await expect(saveRange(page)).toHaveCount(1);

    expect(await fadesOnPress(saveRange(page), '.day.saved')).toBe(0);
  });

  test('a range of days taken away fades whole, its saved days too', async ({ page }) => {
    await openDates(page, { running: true });
    await drag(page, '2026-06-29', '2026-06-30');
    await page.mouse.up();
    await saveRange(page).dispatchEvent('click');
    await drag(page, '2026-06-30', '2026-06-28');
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await expect(day(page, '2026-06-28')).toHaveClass(/\bmarked\b/);
    await stillAll(page);

    expect(
      await fadesOnPress(day(page, '2026-06-28'), '.window:not(:has(.marked)) .day.saved'),
    ).toBeGreaterThan(0);
  });
});

test('the hours of a range of hours being drawn read at 4.5:1 on their green and on white', async ({
  page,
}) => {
  await openTimes(page);
  const column = columns(page).first();
  await column.locator('button.time', { hasText: /^\s*11\s*:/ }).focus();
  // Before the range grows, the hint's shadow falls on the top of the hour held.
  for (const key of ['Shift+Enter', 'ArrowDown', 'ArrowDown']) await page.keyboard.press(key);
  const drawn = column.locator('.row.drag-anchor, .row.drag-way, .row.drag-reached');
  await expect(drawn).toHaveCount(3);
  for (const hour of await drawn.locator('button.time').all()) {
    await expectReadable(page, hour);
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
