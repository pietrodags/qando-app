// The wizard writes nothing to the database until "Crear" is pressed.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled as settled } from '../steps/step-card.js';
import { RECORDED_MS, distinct, expectSmooth, framesStepped } from './card-frames.js';

const WAYS = ['Anónimo', 'Con nombre', 'Con nombre y email'];

/** `--q-space-11`: between the deadline, how they vote, the note and who sends the event. */
const ROOM = 40;

async function toLastStep(page: Page): Promise<void> {
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/new');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page)).toHaveAccessibleName('último paso');
  await settled(page);
}

const choose = (page: Page, way: string): Promise<void> =>
  page.getByRole('radio', { name: way, exact: true }).check();

const info = (page: Page): Locator =>
  page.getByRole('button', { name: 'Qué supone cada opción', exact: true });

interface Edges {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

const NOWHERE = { width: NaN, height: NaN };

async function edges(part: Locator): Promise<Edges> {
  return part.evaluate((element) => {
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return { top: top + window.scrollY, bottom: bottom + window.scrollY, left, right };
  });
}

async function expectRooms(page: Page): Promise<void> {
  const step = currentStep(page);
  const deadline = await edges(step.locator('app-deadline-field'));
  const question = await edges(step.locator('#voter-identity-question'));
  const under = await edges(step.locator('.ways, .asks').last());
  const note = await edges(step.locator('.note-toggle'));
  const who = await edges(step.locator('.who'));

  expect(question.top - deadline.bottom).toBeCloseTo(ROOM, 0);
  expect(note.top - under.bottom).toBeCloseTo(ROOM, 0);
  expect(who.top - note.bottom).toBeCloseTo(ROOM, 0);
}

for (const width of [320, null]) {
  test.describe(width === null ? 'on its screen' : `on a ${String(width)} px phone`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      if (width !== null) {
        test.skip(testInfo.project.name !== 'layout phone', 'once, with the phone');
        await page.setViewportSize({ width, height: 800 });
      }
      await toLastStep(page);
    });

    test('the last step leaves the same room between its four parts, what the way chosen asks open or not', async ({
      page,
    }) => {
      await expectRooms(page);

      await info(page).click();
      await expect(currentStep(page).locator('.asks')).toBeVisible();

      await expectRooms(page);
    });

    test('nothing moves as another way is chosen but the point, which goes to it', async ({
      page,
    }) => {
      const step = currentStep(page);
      const places = async (): Promise<Edges[]> => {
        const parts = await step.locator('.way, app-voter-landscape, .asks, .note-toggle').all();
        return Promise.all(parts.map(edges));
      };
      await info(page).click();
      await expect(step.locator('.asks')).toBeVisible();
      const before = await places();
      expect(before).toHaveLength(WAYS.length + 3);

      for (const way of WAYS) {
        await choose(page, way);
        await expect(step.locator('.way.chosen')).toHaveText(way);

        const { left, right } = await edges(step.locator('.way.chosen'));
        const point = await edges(step.locator('.point'));
        expect((point.left + point.right) / 2, way).toBeCloseTo((left + right) / 2, 0);
        for (const [at, place] of (await places()).entries()) {
          for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
            expect(place[edge], `${way}, ${edge} of ${String(at)}`).toBeCloseTo(
              before[at]?.[edge] ?? NaN,
              0,
            );
          }
        }
      }
    });

    test('each way is pressed on its name or on its piece of the landscape', async ({ page }) => {
      const step = currentStep(page);
      const landscape = await edges(step.locator('app-voter-landscape'));
      const third = (landscape.right - landscape.left) / 3;

      for (const [at, way] of WAYS.entries()) {
        const { width, height } = (await step.locator('.way').nth(at).boundingBox()) ?? NOWHERE;
        const spot = await edges(step.locator('.spot').nth(at));
        const dot = (spot.top + spot.bottom) / 2 - landscape.top;
        for (const y of [4, dot, height - 4]) {
          await choose(page, WAYS[(at + 1) % WAYS.length] ?? '');
          await step
            .locator('.way')
            .nth(at)
            .click({ position: { x: width / 2, y } });
          await expect(page.getByRole('radio', { name: way, exact: true })).toBeChecked();
        }
        expect(width).toBeCloseTo(third, 0);
        expect(height).toBeGreaterThan(landscape.bottom - landscape.top + 14);
      }
    });

    test('the question of the note is written from the left also on two lines', async ({
      page,
    }) => {
      const align = await currentStep(page)
        .locator('.note-toggle')
        .evaluate((question) => getComputedStyle(question).textAlign);
      expect(align).toBe('start');
    });
  });
}

test("the names of the ways, and what the one chosen asks, are said at the least size of the page's text", async ({
  page,
}) => {
  await toLastStep(page);
  await info(page).click();

  const sizes = await currentStep(page)
    .locator('.word, .asks .shown')
    .evaluateAll((texts) => texts.map((text) => getComputedStyle(text).fontSize));

  expect(sizes.length).toBeGreaterThan(WAYS.length);
  expect(new Set(sizes)).toEqual(new Set(['14px']));
});

test('the names keep their lines and their places as they turn bold, at any width', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once: it goes through the widths itself');
  await toLastStep(page);
  const names = currentStep(page).locator('.way');

  for (let width = 320; width <= 720; width += 4) {
    await page.setViewportSize({ width, height: 800 });
    const moved = await names.evaluateAll((ways) =>
      ways.flatMap((way) => {
        const words = [...way.querySelectorAll<HTMLElement>('.word')];
        const placed = (weight: string): { middle: number; top: number }[] =>
          words.map((word) => {
            word.style.cssText = `transition: none; font-weight: ${weight}`;
            const text = document.createRange();
            text.selectNodeContents(word);
            const { left, right, top } = text.getBoundingClientRect();
            word.style.cssText = '';
            return { middle: (left + right) / 2, top };
          });
        const [thin, bold] = [placed('400'), placed('700')];
        const same = thin.every(
          ({ middle, top }, at) =>
            top === bold[at]?.top && Math.abs(middle - bold[at].middle) < 0.1,
        );
        return same && words.length > 0 ? [] : [{ name: way.textContent, thin, bold }];
      }),
    );
    expect(moved, `${String(width)} px`).toEqual([]);
  }
});

test('under the mouse, a way not chosen is named as the one chosen and its ground swells; the one chosen does not', async ({
  page,
  hasTouch,
}) => {
  test.skip(hasTouch, 'a finger rests over nothing');
  await toLastStep(page);
  const step = currentStep(page);
  const way = (name: string): Locator =>
    step.locator('.way', { hasText: new RegExp(`${name}\\s*$`) });
  const ink = (name: string): Promise<string[]> =>
    way(name)
      .locator('.word')
      .first()
      .evaluate((word) => {
        const { color, fontWeight } = getComputedStyle(word);
        return [color, fontWeight];
      });
  const ground = (): Promise<string | null> =>
    step.locator('app-voter-landscape .ground').getAttribute('d');
  await page.mouse.move(0, 0);
  const atRest = await ground();
  const plain = await ink('Anónimo');
  const chosen = await ink('Con nombre');
  expect(plain).not.toEqual(chosen);

  await way('Con nombre').hover();
  expect(await ground()).toBe(atRest);
  expect(await ink('Con nombre')).toEqual(chosen);

  // On its white dot, which grows and goes up with the ground.
  const { width, height } = (await way('Anónimo').boundingBox()) ?? NOWHERE;
  const spot = await edges(step.locator('.spot').first());
  const top = (await edges(way('Anónimo'))).top;
  for (const y of [height / 2, (spot.top + spot.bottom) / 2 - top]) {
    await way('Anónimo').hover({ position: { x: width / 2, y } });
    await expect.poll(() => ink('Anónimo')).toEqual(chosen);
    expect(await ground()).not.toBe(atRest);
  }

  await page.mouse.move(0, 0);
  await expect.poll(() => ink('Anónimo')).toEqual(plain);
  expect(await ground()).toBe(atRest);
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('what is under the ways to vote follows what the one chosen asks as it unfolds and folds, without a jump at its end', async ({
    page,
  }) => {
    await toLastStep(page);
    const step = currentStep(page);
    const sample = await step.evaluateHandle((card) => (): number => {
      const question = card.querySelector('#voter-identity-question');
      const note = card.querySelector('.note-toggle');
      if (!question || !note) throw new Error('Not drawn');
      return note.getBoundingClientRect().top - question.getBoundingClientRect().top;
    });
    const pressed = async (): Promise<number[]> => {
      const tops = await framesStepped(page, sample, () => info(page).click(), RECORDED_MS);
      await settled(page);
      return tops;
    };

    const unfolding = await pressed();
    const unfolded = await sample.evaluate((read) => read());
    const folding = await pressed();
    const folded = await sample.evaluate((read) => read());

    for (const [tops, end] of [
      [unfolding, unfolded],
      [folding, folded],
    ] as const) {
      expect(distinct(tops)).toBeGreaterThan(5);
      expect(tops.at(-1)).toBeCloseTo(end, 1);
    }
    expectSmooth(unfolding, 25);
    // The last frames of the unfolding hardly move: what is left to its place is no step.
    const ending = unfolding.filter((top) => top !== unfolded).at(-1) ?? NaN;
    expect(Math.abs(unfolded - ending)).toBeLessThan(0.5);
  });

  test('the point travels along the ground to the way pressed', async ({ page }) => {
    await toLastStep(page);
    const step = currentStep(page);
    const middles = await step.evaluateHandle((card) => {
      const seen: number[] = [];
      const look = (): void => {
        const point = card.querySelector('.point')?.getBoundingClientRect();
        const middle = point ? Math.round(point.left + point.width / 2) : NaN;
        if (middle !== seen.at(-1)) seen.push(middle);
        requestAnimationFrame(look);
      };
      look();
      return seen;
    });

    await choose(page, 'Con nombre y email');
    await expect(step.locator('.way.chosen')).toHaveText('Con nombre y email');

    const { left, right } = await edges(step.locator('.way.chosen'));
    const end = (left + right) / 2;
    await expect
      .poll(async () => Math.abs(((await middles.jsonValue()).at(-1) ?? NaN) - end))
      .toBeLessThan(1.5);
    const way = await middles.jsonValue();
    expect(way.length).toBeGreaterThan(5);
    expect([...way].sort((a, b) => a - b)).toEqual(way);
  });
});
