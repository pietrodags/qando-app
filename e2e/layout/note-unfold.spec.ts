// The comment of the wizard's last step as the browser draws it while it unfolds and folds, at each
// width: what is under it, from the organizer's name down, follows its box as it grows or shrinks,
// and never jumps when the box comes or goes; folded again, it is back where it was. The API is
// not called for anything these checks need, so nothing is stored or sent.
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled as settled } from '../steps/step-card.js';

// With motion: it watches the note as it unfolds and folds.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const NOTE_LABEL = 'Añade un comentario, si quieres.';

/** How long the frames are recorded for: the motion takes 0.4 s, and the press a moment. */
const RECORDED_MS = 1200;

/** From the home page to the last step, with a title and Saturday 20 June. */
async function toLastStep(page: Page): Promise<void> {
  // A clock that runs from that day: the motion counts its time by the clock, so a clock stopped
  // at a time would hold it at its start.
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page)).toHaveAccessibleName('último paso');
  await settled(page);
}

/** A frame as drawn: the name's top under the note's question, and the height of the note's box. */
interface Frame {
  readonly name: number;
  readonly note: number;
}

/**
 * Every frame drawn from just before pressing the note's question until well after its motion
 * has ended: where the name is under the question's row (so that a scroll of the page changes
 * nothing), and how tall the note's box is, 0 while it is not on the page.
 */
async function framesWhilePressed(page: Page): Promise<Frame[]> {
  const recording = currentStep(page).evaluate(
    (card, ms) =>
      new Promise<Frame[]>((resolve, reject) => {
        const frames: Frame[] = [];
        const start = performance.now();
        const frame = (): void => {
          const row = card.querySelector('.row');
          const name = card.querySelector('app-organizer-name-field');
          if (!row || !name) {
            reject(new Error('Not drawn'));
            return;
          }
          const note = card.querySelector('.grow')?.parentElement;
          frames.push({
            name: name.getBoundingClientRect().top - row.getBoundingClientRect().top,
            note: note?.getBoundingClientRect().height ?? 0,
          });
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else resolve(frames);
        };
        requestAnimationFrame(frame);
      }),
    RECORDED_MS,
  );
  await currentStep(page).getByRole('button', { name: NOTE_LABEL, exact: true }).click();
  const frames = await recording;
  await settled(page);
  return frames;
}

/**
 * From one frame to the next the name moves by what the note's box grows or shrinks, and by the
 * little room above the box that grows with it: never by a jump of its own.
 */
function expectNoJump(frames: readonly Frame[]): void {
  for (const [place, frame] of frames.entries()) {
    const before = frames[place - 1];
    if (!before) continue;
    const jump = frame.name - before.name - (frame.note - before.note);
    expect(
      Math.abs(jump),
      `frame ${String(place)}: ${JSON.stringify([before, frame])}`,
    ).toBeLessThan(3);
  }
}

/** The motion was seen while it moved, over more than a few frames, not only at its ends. */
function expectMoving(frames: readonly Frame[]): void {
  const tallest = Math.max(...frames.map(({ note }) => note));
  expect(tallest).toBeGreaterThan(0);
  const between = frames.filter(({ note }) => note > 0 && note < tallest - 1);
  expect(between.length).toBeGreaterThan(5);
}

test('what is under the comment follows its box as it unfolds and folds, without a jump', async ({
  page,
}) => {
  await toLastStep(page);

  const unfolding = await framesWhilePressed(page);
  const folding = await framesWhilePressed(page);

  expectMoving(unfolding);
  expectNoJump(unfolding);
  expectMoving(folding);
  expectNoJump(folding);
  // Folded again, the name is back where it was before the comment unfolded.
  const [first] = unfolding;
  const last = folding.at(-1);
  expect(last?.note).toBe(0);
  expect(Math.abs((last?.name ?? NaN) - (first?.name ?? NaN))).toBeLessThanOrEqual(0.5);
});
