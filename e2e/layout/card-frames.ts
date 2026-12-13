import { expect, type Locator, type Page } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';

/** How long the frames are recorded for once the motion may start: it takes 0.4 s. */
export const RECORDED_MS = 1200;

const TELLING_PX = 8;

interface Frame {
  readonly card: number;
  /** How far down the card the element `framesWhile` follows (`under`) starts. */
  readonly under: number;
  readonly at: number;
}

/**
 * The current step's card in each frame while `act` runs with the clock held, then for
 * `RECORDED_MS` more with it running. Held, the motion has not taken the card anywhere: every frame
 * shows it as it was.
 */
export async function framesWhile(
  page: Page,
  under: string,
  act: () => Promise<void>,
): Promise<Frame[]> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now);
  // The engine reads the clock once a frame.
  await nextFrames(page);
  const recording = currentStep(page).evaluate(
    (card, { ms, selector, held }) =>
      new Promise<Frame[]>((resolve, reject) => {
        const frames: Frame[] = [];
        let released = NaN;
        const frame = (): void => {
          const below = card.querySelector(selector);
          if (!below) {
            reject(new Error(`No ${selector}`));
            return;
          }
          const { top, height } = card.getBoundingClientRect();
          frames.push({
            card: height,
            under: below.getBoundingClientRect().top - top,
            at: Date.now(),
          });
          if (Number.isNaN(released) && Date.now() !== held) released = performance.now();
          if (performance.now() - released > ms) resolve(frames);
          else requestAnimationFrame(frame);
        };
        // As it is before the press, whose frame may be the next one.
        frame();
      }),
    { ms: RECORDED_MS, selector: under, held: now },
  );
  await act();
  await nextFrames(page);
  await page.clock.setSystemTime(now);
  const frames = await recording;
  const held = frames.filter(({ at }) => at === now);
  expect(held.length).toBeGreaterThan(5);
  for (const { card } of held) expect(card).toBeCloseTo(held[0]?.card ?? NaN, 0);
  return frames;
}

export async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame += 1) await new Promise(requestAnimationFrame);
  });
}

/**
 * From the first frame to the last, at least `least` away (that way: shorter when negative, either
 * when 0), never back nor past the end, and drawn at more than a few places between them (too close
 * to tell under `TELLING_PX`).
 */
export function expectSmooth(lengths: readonly number[], least: number): void {
  const first = lengths[0] ?? NaN;
  const last = lengths.at(-1) ?? NaN;
  const way = Math.sign(last - first);
  expect((last - first) * Math.sign(least)).toBeGreaterThanOrEqual(Math.abs(least));
  for (const [place, length] of lengths.entries()) {
    if (way === 0) expect(Math.abs(length - first), `frame ${String(place)}`).toBeLessThan(1);
    const before = lengths[place - 1] ?? first;
    expect((length - before) * way, `frame ${String(place)}`).toBeGreaterThan(-1);
    expect((last - length) * way, `frame ${String(place)}`).toBeGreaterThan(-1);
  }
  if (Math.abs(last - first) < TELLING_PX) return;
  const between = lengths.filter(
    (length) => (length - first) * way > 1 && (last - length) * way > 1,
  );
  expect(new Set(between.map(Math.round)).size).toBeGreaterThan(5);
}

/** As far under them as the round arrows' shadow reaches (`--q-shadow-raised`). */
const SHADOW_REACH = 22;

/** What is under the round arrows (`.nav`) of the step on screen starts past their shadow. */
export async function expectShadowRoomUnderArrows(page: Page, under: Locator): Promise<void> {
  const arrows = await currentStep(page).locator('.nav').boundingBox();
  const box = await under.boundingBox();
  expect((box?.y ?? NaN) - ((arrows?.y ?? NaN) + (arrows?.height ?? NaN))).toBeGreaterThanOrEqual(
    SHADOW_REACH,
  );
}
