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

/**
 * `card`'s height in each frame while `act` runs with the clock held, then for `ms` more with it
 * running. Held, the motion has not taken the card anywhere: every frame shows it as it was.
 */
export async function heldHeights(
  page: Page,
  card: Locator,
  act: () => Promise<void>,
  ms = RECORDED_MS,
): Promise<number[]> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now);
  // The engine reads the clock once a frame.
  await nextFrames(page);
  const recording = card.evaluate(
    (element, { ms, held }) =>
      new Promise<{ height: number; at: number }[]>((resolve) => {
        const frames: { height: number; at: number }[] = [];
        let released = NaN;
        const frame = (): void => {
          frames.push({ height: element.getBoundingClientRect().height, at: Date.now() });
          if (Number.isNaN(released) && Date.now() !== held) released = performance.now();
          if (performance.now() - released > ms) resolve(frames);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
    { ms, held: now },
  );
  await act();
  await nextFrames(page);
  await page.clock.setSystemTime(now);
  const frames = await recording;
  const all = JSON.stringify(frames.map(({ height }) => Math.round(height * 10) / 10));
  const held = frames.filter(({ at }) => at === now);
  expect(held.length, all).toBeGreaterThanOrEqual(5);
  for (const { height } of held) expect(height, all).toBeCloseTo(held[0]?.height ?? NaN, 0);
  return frames.map(({ height }) => height);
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

/**
 * From the first height to the last, more than 10 px apart, with no step of more than half the way
 * and drawn at more than a few places between them: a glide, which may go past its end and back.
 */
export function expectGlides(heights: readonly number[]): void {
  const first = heights[0] ?? NaN;
  const last = heights.at(-1) ?? NaN;
  const all = JSON.stringify(heights.map(Math.round));
  expect(Math.abs(last - first), all).toBeGreaterThan(10);
  const steps = heights.slice(1).map((height, place) => Math.abs(height - (heights[place] ?? 0)));
  expect(Math.max(...steps), all).toBeLessThan(Math.abs(last - first) / 2);
  const between = heights.filter(
    (height) => Math.abs(height - first) > 1 && Math.abs(height - last) > 1,
  );
  expect(between.length, all).toBeGreaterThan(5);
}

export async function expectShadowRoomUnderArrows(page: Page, under: Locator): Promise<void> {
  const arrows = currentStep(page).locator('.nav :is(a, button)');
  // Their shadows at rest: under the mouse that pressed one, it is a thin ring.
  await page.mouse.move(0, 0);
  await nextFrames(page);
  await expect
    .poll(() => arrows.evaluateAll((all) => all.flatMap((arrow) => arrow.getAnimations()).length))
    .toBe(0);
  const shadowsEnd = await arrows.evaluateAll((buttons) => {
    const drawn = buttons.filter((button) => button.getBoundingClientRect().width > 0);
    if (drawn.length === 0) return NaN;
    return Math.max(
      ...drawn.map((button) => {
        // One reach per shadow; the commas inside a colour's parentheses split nothing.
        const reaches = getComputedStyle(button)
          .boxShadow.split(/,(?![^(]*\))/)
          .filter((shadow) => !shadow.includes('inset'))
          .map((shadow) => {
            const [, y = 0, blur = 0, spread = 0] = (shadow.match(/-?[\d.]+px/g) ?? []).map(
              parseFloat,
            );
            return y + blur + spread;
          });
        return button.getBoundingClientRect().bottom + Math.max(0, ...reaches);
      }),
    );
  });
  const box = await under.boundingBox();
  expect(box?.y ?? NaN).toBeGreaterThanOrEqual(shadowsEnd);
}
