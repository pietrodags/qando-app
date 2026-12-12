// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { columns, mark, openTimes } from './times-step.js';

/** Where the step's forward arrow is, from the top of the page, read in one go. */
function forwardTop(page: Page): Promise<number> {
  return currentStep(page)
    .getByRole('button', { name: 'Siguiente', exact: true })
    .evaluate((arrow) => arrow.getBoundingClientRect().top + window.scrollY);
}

function listHeight(column: Locator): Promise<number> {
  return column.locator('.hours').evaluate((list) => list.getBoundingClientRect().height);
}

/**
 * A measure once the page has stopped moving: the step's card and the one before it settle for
 * a moment after the step opens, and the page may still scroll to the focus.
 */
async function settled(read: () => Promise<number>): Promise<number> {
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        const now = await read();
        const still = Math.abs(now - last) < 0.5;
        last = now;
        return still;
      },
      { intervals: [200] },
    )
    .toBe(true);
  return last;
}

async function box(element: Locator): Promise<{ x: number; y: number; width: number }> {
  const found = await element.boundingBox();
  if (!found) throw new Error('Not drawn');
  return found;
}

/**
 * Whether the first list of hours and the step's arrows stay where they are over a few frames,
 * once the page has had two frames to take the screen's size.
 */
function stays(page: Page): Promise<boolean> {
  return currentStep(page).evaluate(async (step) => {
    const frame = (): Promise<void> =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    const read = (): string => {
      const list = step.querySelector('.hours')?.getBoundingClientRect().height;
      const arrows = step.querySelector('app-step-pager')?.getBoundingClientRect().top;
      return `${String(list)} ${String(arrows)}`;
    };
    await frame();
    await frame();
    const first = read();
    for (let left = 6; left > 0; left--) {
      await frame();
      if (read() !== first) return false;
    }
    return true;
  });
}

test('with a mouse under 650 px, the lists and the arrows stay still at every screen height', async ({
  page,
}) => {
  const width = page.viewportSize()?.width ?? 0;
  test.skip(width >= 650, 'Only under 650 px is the room of the lists measured.');
  await page.setViewportSize({ width, height: 640 });
  await openTimes(page);

  // An hour's row is 41 px tall: 41 heights in a row leave every spare under the lists.
  const moving: number[] = [];
  for (let height = 640; height < 681; height++) {
    await page.setViewportSize({ width, height });
    if (!(await stays(page))) moving.push(height);
  }

  expect(moving).toEqual([]);
});

for (const finger of [false, true]) {
  test.describe(finger ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch: finger });

    test('nothing under the columns moves when the trash comes, on a screen with room for it', async ({
      page,
    }) => {
      await page.setViewportSize({ width: page.viewportSize()?.width ?? 0, height: 1100 });
      await openTimes(page);
      const before = await settled(() => forwardTop(page));

      await mark(page, columns(page).first(), 10);

      await expect(
        columns(page).first().getByRole('button', { name: 'Limpiar horarios' }),
      ).toBeVisible();
      expect(await settled(() => forwardTop(page))).toBeCloseTo(before, 0);
    });

    test('its place, kept, is as tall as the trash, and from 650 px with a mouse the arrows are right under it', async ({
      page,
    }) => {
      await page.setViewportSize({ width: page.viewportSize()?.width ?? 0, height: 1100 });
      await openTimes(page);

      const { height, gap } = await currentStep(page).evaluate((step) => {
        const place = step.querySelector('.clear-place.kept')?.getBoundingClientRect();
        const arrows = step.querySelector('app-step-pager')?.getBoundingClientRect();
        if (!place || !arrows) throw new Error('No kept place, or no arrows');
        return { height: place.height, gap: arrows.top - place.bottom };
      });

      expect(height).toBeCloseTo(40, 0);
      // With a finger the row of the "+" is between them; under 650 px, where the room of the
      // lists is measured with it, the arrows keep their own room.
      if (!finger) expect(gap).toBeCloseTo((page.viewportSize()?.width ?? 0) < 650 ? 12 : 0, 0);
    });

    test('on a short phone the trash takes no hour from the lists when it comes', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await openTimes(page);
      const first = columns(page).first();
      const before = await settled(() => listHeight(first));

      await mark(page, first, 10);

      await expect(first.getByRole('button', { name: 'Limpiar horarios' })).toBeVisible();
      expect(await settled(() => listHeight(first))).toBeCloseTo(before, 0);
    });

    test('the trash is centred under its column, and its question stays inside it', async ({
      page,
    }) => {
      await openTimes(page);
      const first = columns(page).first();
      await mark(page, first, 10);
      const list = first.locator('.well');
      const trash = first.getByRole('button', { name: 'Limpiar horarios' });

      const column = await box(list);
      const icon = await box(trash);
      expect(Math.abs(icon.x + icon.width / 2 - (column.x + column.width / 2))).toBeLessThanOrEqual(
        1,
      );

      await (finger ? trash.tap() : trash.click());
      const question = first.getByRole('group', { name: '¿Borrar?', exact: true });
      await expect(question).toBeVisible();
      for (const part of [
        question.locator('.question'),
        question.getByRole('button', { name: 'Sí' }),
        question.getByRole('button', { name: 'No' }),
      ]) {
        const each = await box(part);
        expect(each.x).toBeGreaterThanOrEqual(column.x - 0.5);
        expect(each.x + each.width).toBeLessThanOrEqual(column.x + column.width + 0.5);
      }
    });

    test('the trash of a column opened on the summary is centred under it too', async ({
      page,
    }) => {
      await openTimes(page);
      await mark(page, columns(page).first(), 10);
      await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
      const options = currentStep(page).getByRole('list').first();
      await (finger ? options.tap() : options.click());
      const open = columns(page);
      await expect(open).toHaveCount(1);
      const trash = open.getByRole('button', { name: 'Limpiar horarios' });

      const column = await box(open.locator('.well'));
      const icon = await box(trash);
      expect(Math.abs(icon.x + icon.width / 2 - (column.x + column.width / 2))).toBeLessThanOrEqual(
        1,
      );
    });
  });
}

test('the page scrolls for a column’s question to end on the screen, 10 px above its bottom', async ({
  page,
}) => {
  const width = page.viewportSize()?.width ?? 0;
  test.skip(width < 650, 'Under 650 px the lists take their room from the screen’s height.');
  await openTimes(page);
  const column = columns(page).first();
  await mark(page, column, 9);
  const asker = column.locator('app-ask-first-button');
  const end = await asker.evaluate((host) => host.getBoundingClientRect().bottom + window.scrollY);
  // The trash whole on the screen, its question taller than the room left under it.
  await page.setViewportSize({ width, height: Math.ceil(end) + 1 });

  await column.getByRole('button', { name: 'Limpiar horarios' }).click();

  await expect(column.getByRole('group', { name: '¿Borrar?' })).toBeVisible();
  const { under, scrolled } = await asker.evaluate((host) => ({
    under: window.innerHeight - host.getBoundingClientRect().bottom,
    scrolled: window.scrollY,
  }));
  expect(scrolled).toBeGreaterThan(0);
  expect(under).toBeCloseTo(10, 0);
});
