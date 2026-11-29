// The years and the options counter of the wizard's steps of columns, the times and the summary,
// as the browser draws them at each width. The years of the days on screen stand in a line of their
// own between the question and the columns: the first at the first column's left edge, the second
// at the last column's right edge, only the first when the days are all of a year other than this
// one, none when they are all of this one; the line is there all the same, so the columns never
// move. With a mouse a chevron at each side of the columns moves them, level with their headers;
// without one they slide. The counter is over the arrows; without a mouse in the middle of the row
// of the "+" button, which is always there, so nothing moves when it comes. From the times to their
// summary nothing jumps either: the question and the columns keep their places. The wizard sends
// nothing before its last step, so nothing is stored.
import { expect, type Page, test } from '@playwright/test';
import { day, monthArrow, press } from '../steps/dates-calendar.js';
import { currentStep, stepsSettled as settled } from '../steps/step-card.js';
import { centre, drawn, middle } from './column-years.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * From the home page to the times step, with `days` days from `first` and "Horario" on, pressed
 * with a finger or the mouse, once its card has come in and the step before has folded away: a
 * time focused meanwhile, with the card still lower than it stays, would scroll the page.
 */
async function toTimes(
  page: Page,
  first: string,
  days: number,
  finger = false,
  today = new Date(`${first}T10:00:00Z`).getTime() - 5 * DAY_MS,
): Promise<void> {
  await page.clock.setFixedTime(today);
  await page.goto('/');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  // The calendar opens on today's month: on to the first day's.
  const now = new Date(today);
  const months =
    (Number(first.slice(0, 4)) - now.getUTCFullYear()) * 12 +
    Number(first.slice(5, 7)) -
    1 -
    now.getUTCMonth();
  for (let month = 0; month < months; month++) {
    await press(monthArrow(page, 'Mes siguiente'), finger);
  }
  for (let place = 0; place < days; place++) {
    const date = new Date(Date.parse(first) + place * DAY_MS).toISOString().slice(0, 10);
    // On to the next month once its first day is the one to mark.
    if (place > 0 && date.endsWith('-01')) await press(monthArrow(page, 'Mes siguiente'), finger);
    await press(day(page, date), finger);
  }
  await currentStep(page).getByRole('switch', { name: 'Horario', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page).locator('app-wizard-times')).toBeVisible();
  await settled(page);
}

/** From the times step, with every column on one page, to the summary. */
async function toSummary(page: Page): Promise<void> {
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page).locator('app-wizard-summary')).toBeVisible();
}

/** What the browser draws of the step's years, question and columns, in one go. */
async function drawnStep(page: Page) {
  await page.mouse.move(0, 0);
  await settled(page);
  return currentStep(page).evaluate((card) => {
    const boxOf = (element: Element | null | undefined) => {
      if (!element) throw new Error('Not drawn');
      const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
      return { left, top, right, bottom, width, height };
    };
    const headers = [...card.querySelectorAll('.column:not([inert]) app-column-header')];
    const line = card.querySelector('.window > .years');
    const arrow = (way: string) => card.querySelector(`app-column-arrow[way="${way}"]`);
    const button = (way: string) => arrow(way)?.querySelector('button') ?? null;
    return {
      question: boxOf(card.querySelector('.question')),
      line: boxOf(line),
      years: [...(line?.querySelectorAll('.year') ?? [])].map((year) => ({
        text: year.textContent.trim(),
        box: boxOf(year),
      })),
      shown: headers.length,
      first: boxOf(headers[0]),
      last: boxOf(headers.at(-1)),
      card: boxOf(card),
      chevrons: (['back', 'forward'] as const).map((way) => ({
        way,
        there: button(way) !== null,
        box: button(way) ? boxOf(button(way)) : null,
        disabled: button(way)?.getAttribute('aria-disabled') ?? null,
      })),
      overflowing: document.documentElement.scrollWidth > innerWidth,
    };
  });
}
type Seen = Awaited<ReturnType<typeof drawnStep>>;

/** The headers' top below the question's top: what the columns never change. */
const headersBelow = ({ first, question }: Seen): number => first.top - question.top;

const near = (a: number, b: number, by: number): void => {
  expect(Math.abs(a - b), `${String(a)} against ${String(b)}`).toBeLessThanOrEqual(by);
};

/** The years' line is under the question and over the headers, close to both. */
function expectLineBetween({ question, line, first }: Seen): void {
  expect(line.top).toBeGreaterThanOrEqual(question.bottom);
  expect(line.bottom).toBeLessThanOrEqual(first.top);
  expect(line.top - question.bottom).toBeLessThan(4);
  expect(first.top - line.bottom).toBeLessThan(6);
}

for (const step of ['times', 'summary'] as const) {
  test.describe(`the ${step} step`, () => {
    test('puts both years on a line of their own, over the first and the last column', async ({
      page,
    }) => {
      await toTimes(page, '2026-12-31', 3);
      if (step === 'summary') await toSummary(page);

      const now = await drawnStep(page);

      expect(now.years.map(({ text }) => text)).toEqual(['2026', '2027']);
      near(now.years[0]?.box.left ?? NaN, now.first.left, 1);
      near(now.years[1]?.box.right ?? NaN, now.last.right, 1);
      expectLineBetween(now);
      expect(now.years[0]?.box.top).toBeGreaterThanOrEqual(now.question.bottom);
      expect(now.years[0]?.box.bottom).toBeLessThanOrEqual(now.first.top);
    });

    test('puts only the first year, at the first column, when the days are of another year', async ({
      page,
    }) => {
      await toTimes(page, '2027-01-12', 3, false, new Date('2026-11-29T10:00:00Z').getTime());
      if (step === 'summary') await toSummary(page);

      const now = await drawnStep(page);

      expect(now.years.map(({ text }) => text)).toEqual(['2027', '']);
      near(now.years[0]?.box.left ?? NaN, now.first.left, 1);
      expectLineBetween(now);
    });

    test('shows no year, but keeps the line, when the days are all of this year; the columns stay', async ({
      page,
    }) => {
      await toTimes(page, '2026-12-28', 3, false, new Date('2026-11-29T10:00:00Z').getTime());
      if (step === 'summary') await toSummary(page);
      const same = await drawnStep(page);

      // The same screen on a page of its own, with days of two years.
      const other = await page.context().newPage();
      await toTimes(other, '2026-12-31', 3, false, new Date('2026-11-29T10:00:00Z').getTime());
      if (step === 'summary') await toSummary(other);
      const two = await drawnStep(other);

      expect(same.years.map(({ text }) => text)).toEqual(['', '']);
      expect(same.line.height).toBeGreaterThan(0);
      expectLineBetween(same);
      near(headersBelow(same), headersBelow(two), 0.5);
    });
  });
}

for (const step of ['times', 'summary'] as const) {
  for (const finger of [false, true]) {
    test.describe(`the ${step} step, ${finger ? 'with a finger' : 'with a mouse'}`, () => {
      test.use({ hasTouch: finger });

      test(
        finger
          ? 'keeps the chevrons unseen, the columns sliding'
          : 'puts the chevrons level with the headers, beside the columns',
        async ({ page }) => {
          await toTimes(page, '2026-06-20', 9, finger);
          if (step === 'summary') await toSummary(page);
          const width = page.viewportSize()?.width ?? 0;

          const now = await drawnStep(page);

          expect(now.chevrons.map(({ way }) => way)).toEqual(['back', 'forward']);
          if (finger) {
            for (const { box, there } of now.chevrons) {
              expect(there).toBe(true);
              expect(box?.width).toBeLessThanOrEqual(1);
              expect(box?.height).toBeLessThanOrEqual(1);
            }
            if (width === 375) expect(now.shown).toBe(3);
            if (width === 768) expect(now.shown).toBe(4);
            expect(now.overflowing).toBe(false);
            return;
          }
          const [back, forward] = now.chevrons;
          if (!back?.box || !forward?.box) throw new Error('No chevrons');
          const headers = (now.first.top + now.first.bottom) / 2;
          near((back.box.top + back.box.bottom) / 2, headers, 1);
          near((forward.box.top + forward.box.bottom) / 2, headers, 1);
          expect(back.box.right).toBeLessThanOrEqual(now.first.left);
          expect(forward.box.left).toBeGreaterThanOrEqual(now.last.right);
          for (const box of [back.box, forward.box]) {
            expect(box.left).toBeGreaterThanOrEqual(now.card.left);
            expect(box.right).toBeLessThanOrEqual(now.card.right);
          }
          expect(back.disabled).toBe('true');
          expect(forward.disabled).toBeNull();
          expect(now.overflowing).toBe(false);
        },
      );
    });
  }
}

/**
 * Where the browser draws the step's question and its columns on screen, by name, and how large
 * and how aligned the question is; with the mouse away, so that nothing is under it.
 */
async function placed(page: Page) {
  await page.mouse.move(0, 0);
  await settled(page);
  return currentStep(page).evaluate((card) => {
    const question = card.querySelector('.question');
    if (!question) throw new Error('No question');
    const boxes: [string, Element][] = [
      ['the question', question],
      // Each column, and its box of hours or of times under the room of its ︿.
      ...[...card.querySelectorAll('.column:not([inert])')].flatMap(
        (column, at): [string, Element][] => {
          const name = `column ${String(at + 1)}`;
          const box = column.querySelector('.well, .no-times, .blocks');
          if (!box) throw new Error(`No box in ${name}`);
          return [
            [name, column],
            [`${name}'s box`, box],
          ];
        },
      ),
    ];
    const { fontSize, textAlign } = getComputedStyle(question);
    return {
      fontSize,
      textAlign,
      boxes: boxes.map(([name, element]) => {
        const { left, top, width } = element.getBoundingClientRect();
        return { name, left, top, width };
      }),
    };
  });
}

/** What `now` places is where `before` placed it, box by box. */
function expectInPlace(now: Awaited<ReturnType<typeof placed>>, before: typeof now): void {
  expect(now.boxes.map(({ name }) => name)).toEqual(before.boxes.map(({ name }) => name));
  now.boxes.forEach((box, at) => {
    for (const side of ['left', 'top', 'width'] as const) {
      expect(box[side], `${box.name}, ${side}`).toBeCloseTo(before.boxes[at]?.[side] ?? NaN, 1);
    }
  });
}

// From the times to their summary and back the columns do not move: the summary asks its question
// where the times asked theirs, as large and centred, and each column on screen keeps its place
// and its width, its box starting at the same height, also with the page scrolled down to the
// arrows; only how long the columns and the card are changes.
for (const finger of [false, true]) {
  test.describe(finger ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch: finger });

    for (const days of [3, 6]) {
      test(`the summary of ${String(days)} days asks "¿Confirmas?" where the times asked their question, its columns where theirs were`, async ({
        page,
      }) => {
        await toTimes(page, '2026-06-20', days, finger);
        const arrows = currentStep(page).locator('app-step-pager button.arrow');
        /** Moves the columns with the chevron `at` as far as it goes, by keyboard: it is kept for it. */
        const toEnd = async (at: 'first' | 'last'): Promise<void> => {
          const chevron = currentStep(page).locator(
            `app-column-arrow[way="${at === 'last' ? 'forward' : 'back'}"] button`,
          );
          while (
            (await chevron.count()) > 0 &&
            (await chevron.getAttribute('aria-disabled')) === null
          ) {
            await chevron.focus();
            await page.keyboard.press('Enter');
            await settled(page);
          }
        };
        /**
         * Where the step places its parts with the arrow `at` in sight, as whoever presses it sees
         * them: the page scrolled down to it if it is below the screen.
         */
        const seenFrom = async (at: 'first' | 'last') => {
          await arrows[at]().scrollIntoViewIfNeeded();
          return placed(page);
        };
        // On the last page of columns, where "Siguiente" leads to the summary.
        await toEnd('last');
        const times = await seenFrom('last');

        await toSummary(page);

        await expect(currentStep(page).locator('.question')).toHaveText('¿Confirmas?');
        const summary = await placed(page);
        expect([times.fontSize, summary.fontSize]).toEqual(['16px', '16px']);
        expect(summary.textAlign).toBe('center');
        expectInPlace(summary, times);

        // On the first page of columns, where the arrow back leads to the times.
        await toEnd('first');
        const first = await seenFrom('first');
        await press(arrows.first(), finger);

        await expect(currentStep(page).locator('app-wizard-times')).toBeVisible();
        expectInPlace(await placed(page), first);
      });
    }
  });
}

// A step that folds into its tab clips what it holds only at its foot: its question, which comes
// up a little over the step's content, stays whole as the summary's step folds on to the last.
// Seen while it folds: once folded, the step no longer holds it.
test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test("keeps the summary's question whole as its step folds into its tab", async ({ page }) => {
    await toTimes(page, '2026-06-20', 3, false);
    await toSummary(page);

    await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
    const folded = page.locator('section.step', { has: page.locator('app-wizard-summary') });
    await expect(folded).not.toHaveClass(/\bcard\b/);

    // How far the question's top is under what clips it, from the question up to its step.
    const cut = await folded.evaluate((step) => {
      const question = step.querySelector('.question');
      if (!question) throw new Error('No question');
      const top = question.getBoundingClientRect().top;
      let cut = 0;
      for (let box = question.parentElement; box && box !== step; box = box.parentElement) {
        const style = getComputedStyle(box);
        const edge = box.getBoundingClientRect().top;
        if (['clip', 'hidden', 'auto', 'scroll'].includes(style.overflowY)) {
          cut = Math.max(cut, edge - top);
        }
        const inset = /^inset\((-?[\d.]+)px/.exec(style.clipPath);
        if (inset) cut = Math.max(cut, edge + Number(inset[1]) - top);
      }
      return cut;
    });

    expect(cut).toBeLessThanOrEqual(0);
  });
});

// A day without times is drawn at the size of a day with them, so that its box's edges are where
// its summary's box has them: neither its outline nor its hours are scaled.
test('draws the outline and the hours of a day without times unscaled', async ({ page }) => {
  await toTimes(page, '2026-06-20', 3, false);

  const days = await currentStep(page).evaluate((card) =>
    [...card.querySelectorAll('.column:not([inert]) .well')].map((well) => ({
      outline: getComputedStyle(well, '::after').transform,
      hours: [
        ...new Set(
          [...well.querySelectorAll('.time')].map((time) => getComputedStyle(time).transform),
        ),
      ],
    })),
  );

  // Two or three on screen, with the screen's width.
  expect(days.length).toBeGreaterThan(1);
  for (const day of days) expect(day).toEqual({ outline: 'none', hours: ['none'] });
});

for (const finger of [false, true]) {
  test.describe(finger ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch: finger });

    test('the options counter comes over the arrows, in the middle, and the columns stay', async ({
      page,
    }) => {
      // 48 days, two times on the first: 49 options, and its trash under it. A third time: 50.
      await toTimes(page, '2026-06-16', 48, finger);
      const column = currentStep(page).getByRole('group').first();
      const mark = async (hour: number): Promise<void> => {
        await column
          .locator('button.time', { hasText: new RegExp(`^\\s*${String(hour)}\\s*:`) })
          .focus();
        await page.keyboard.press('Enter');
      };
      await mark(9);
      await mark(10);
      const counter = currentStep(page).locator('app-option-counter .counter');
      await expect(counter).toHaveCount(0);
      const before = await drawn(page);

      await mark(11);

      await expect(counter).toHaveText('50 de 60 opciones');
      const after = await drawn(page);
      const pill = await counter.evaluate((element) => {
        const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
        return { left, top, right, bottom, width, height };
      });
      expect(after.first.top).toBeCloseTo(before.first.top, 0);
      expect(
        Math.abs(centre(pill) - (after.back.left + after.forward.right) / 2),
      ).toBeLessThanOrEqual(1);
      expect(pill.top).toBeGreaterThanOrEqual(after.columns.bottom);
      expect(pill.bottom).toBeLessThanOrEqual(after.forward.top);
      if (finger) {
        // In the row of the button that shows the "+", which was there before: nothing moves.
        const adder = currentStep(page).getByRole('button', {
          name: 'Guardar una hora',
          exact: true,
        });
        const row = await currentStep(page)
          .locator('app-save-offer')
          .evaluate((element) => {
            const { top, height } = element.getBoundingClientRect();
            return { top, height };
          });
        await expect(adder).toBeVisible();
        expect(Math.abs(middle(pill) - (row.top + row.height / 2))).toBeLessThanOrEqual(1);
        expect(after.forward.top).toBeCloseTo(before.forward.top, 0);
      }
    });
  });
}
