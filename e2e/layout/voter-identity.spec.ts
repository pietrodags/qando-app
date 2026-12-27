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

/** Drawn by the page as it is laid out, wherever it is scrolled. */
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
  const under = await edges(step.locator('.tips, .choices').last());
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

    test('the last step leaves the same room between its four parts, what each way means open or not', async ({
      page,
    }) => {
      await expectRooms(page);

      await info(page).click();
      await expect(currentStep(page).locator('.tips')).toBeVisible();

      await expectRooms(page);
    });

    test('nothing moves as another way is chosen, and the tip points at it', async ({ page }) => {
      const step = currentStep(page);
      const places = async (): Promise<Edges[]> => {
        const parts = await step.locator('.choice, .tips, .note-toggle').all();
        return Promise.all(parts.map(edges));
      };
      await info(page).click();
      await expect(step.locator('.tips')).toBeVisible();
      const before = await places();
      expect(before).toHaveLength(WAYS.length + 2);

      for (const way of WAYS) {
        await choose(page, way);

        await expect
          .poll(async () => {
            const { left, right } = await edges(step.locator('.choice.chosen'));
            const point = await step.locator('.tips').evaluate((tips) => {
              const drawn = getComputedStyle(tips, '::before');
              return tips.getBoundingClientRect().left + Number.parseFloat(drawn.left);
            });
            return Math.abs(point - (left + right) / 2);
          }, way)
          .toBeLessThan(4);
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

test("what each way means is said at the least size of the page's text", async ({ page }) => {
  await toLastStep(page);
  await info(page).click();

  const size = await currentStep(page)
    .locator('.tip.shown p')
    .first()
    .evaluate((text) => getComputedStyle(text).fontSize);

  expect(size).toBe('14px');
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('what is under the ways to vote follows the tip as it unfolds and folds, without a jump at its end', async ({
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
    expectSmooth(unfolding, 40);
    // The last frames of the unfolding hardly move: what is left to its place is no step.
    const ending = unfolding.filter((top) => top !== unfolded).at(-1) ?? NaN;
    expect(Math.abs(unfolded - ending)).toBeLessThan(0.5);
  });
});
