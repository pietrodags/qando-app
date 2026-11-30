// The wizard's small arrows as the browser draws them: the chevrons beside the columns of times
// are the dates step's month arrows, at rest and under the mouse; the quarter arrows beside a
// marked time, with a mouse and with a finger; and the arrow outside the row of the day a range
// being made has reached, red as the trash under the mouse. The wizard sends nothing before its
// last step, so nothing is stored.
import { expect, type Locator, test } from '@playwright/test';
import { day, monthArrow } from '../steps/dates-calendar.js';
import { currentStep } from '../steps/step-card.js';
import { columns, mark, onToTimes, openDates, openTimes } from './times-step.js';

/** What the eye sees of a chevron button. */
interface Look {
  readonly width: number;
  readonly height: number;
  readonly icon: string;
  readonly stroke: string | null;
  readonly color: string;
  readonly transform: string;
}

/** A chevron button's look, once its transitions have ended. */
async function look(arrow: Locator): Promise<Look> {
  await expect.poll(() => arrow.evaluate((button) => button.getAnimations().length)).toBe(0);
  return arrow.evaluate((button: HTMLElement) => {
    const style = getComputedStyle(button);
    const icon = button.querySelector('svg');
    return {
      // Its own size, which a transform leaves as it is.
      width: button.offsetWidth,
      height: button.offsetHeight,
      icon:
        icon === null ? '' : `${getComputedStyle(icon).width} × ${getComputedStyle(icon).height}`,
      stroke: icon?.getAttribute('stroke-width') ?? null,
      color: style.color,
      transform: style.transform,
    };
  });
}

test('the chevrons beside the columns are the month arrows, at rest and under the mouse', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await openDates(page);
  const month = monthArrow(page, 'Mes siguiente');
  const monthAtRest = await look(month);
  await month.hover();
  const monthUnderTheMouse = await look(month);
  // From 16 to 23 June: more columns than the card shows, so the chevrons are there.
  for (let date = 16; date <= 23; date++) await day(page, `2026-06-${String(date)}`).click();
  await onToTimes(page, 8);
  const chevron = currentStep(page).locator('app-column-arrow button:not([aria-disabled])');

  expect(await look(chevron)).toEqual(monthAtRest);
  await chevron.hover();
  expect(await look(chevron)).toEqual(monthUnderTheMouse);
});

for (const finger of [false, true]) {
  test.describe(finger ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch: finger });

    test('the quarter arrows beside a marked time', async ({ page }, testInfo) => {
      const once = finger ? 'layout phone' : 'layout desktop';
      test.skip(testInfo.project.name !== once, `once, on the ${finger ? 'phone' : 'laptop'}`);
      await openTimes(page);
      await mark(page, columns(page).first(), 10);
      const arrows = columns(page).first().locator('.quarter');

      await expect(arrows).toHaveCount(2);
      // 16 px beside the band with a mouse, 20 px at a row's ends with a finger.
      expect(
        await arrows.evaluateAll((all) => all.map((arrow) => getComputedStyle(arrow).fontSize)),
      ).toEqual(finger ? ['20px', '20px'] : ['16px', '16px']);
    });
  });
}

test("the way of a range being made is larger, red as the trash under the mouse, inside the step's card", async ({
  page,
}) => {
  await openDates(page);
  // Dragged with the mouse from Wednesday 17 June to Sunday 21, the last day of its row, held.
  const start = await day(page, '2026-06-17').boundingBox();
  const end = await day(page, '2026-06-21').boundingBox();
  await page.mouse.move((start?.x ?? NaN) + 10, (start?.y ?? NaN) + 10);
  await page.mouse.down();
  await page.mouse.move((end?.x ?? NaN) + 10, (end?.y ?? NaN) + 10, { steps: 10 });
  const red = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--q-danger)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });

  const card = await currentStep(page).boundingBox();

  const way = await currentStep(page)
    .locator('.day.drag-reached')
    .evaluate((reached) => {
      const arrow = getComputedStyle(reached, '::before');
      // Placed against the grid, the positioned box around the days.
      const grid = reached.closest('.grid')?.getBoundingClientRect();
      const left = (grid?.left ?? NaN) + parseFloat(arrow.left);
      return {
        content: arrow.content,
        color: arrow.color,
        size: arrow.fontSize,
        weight: arrow.fontWeight,
        width: arrow.width,
        from: left,
        to: left + parseFloat(arrow.width),
      };
    });
  const { from, to, ...drawn } = way;
  // Below 650 px the month's card reaches the step's sides: the arrow's box is narrower, nearer
  // the day, and it stays on the step's card.
  const narrow = (page.viewportSize()?.width ?? NaN) < 650;
  expect(drawn).toEqual({
    content: '"›"',
    color: red,
    size: '32px',
    weight: '400',
    width: narrow ? '12px' : '20px',
  });
  expect(from).toBeGreaterThanOrEqual(card?.x ?? NaN);
  expect(to).toBeLessThanOrEqual((card?.x ?? NaN) + (card?.width ?? NaN));
});
