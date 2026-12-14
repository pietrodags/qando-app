import { expect, type JSHandle, type Locator, type Page } from '@playwright/test';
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
 * The current step's card in each frame from one taken before `act` starts, while it runs with the
 * clock held, then for `RECORDED_MS` more with it running. Held, the motion has not taken the card
 * anywhere: every frame shows it as it was.
 */
export async function framesWhile(
  page: Page,
  under: string,
  act: () => Promise<void>,
): Promise<Frame[]> {
  const now = await holdClock(page);
  const recording = await record(
    await currentStep(page).evaluateHandle(
      (card, selector) => () => {
        const below = card.querySelector(selector);
        if (!below) throw new Error(`No ${selector}`);
        const { top, height } = card.getBoundingClientRect();
        return { card: height, under: below.getBoundingClientRect().top - top, at: Date.now() };
      },
      under,
    ),
  );
  await act();
  const frames = await releaseClock(page, recording, now, RECORDED_MS);
  const held = frames.filter(({ at }) => at === now);
  expect(held.length).toBeGreaterThan(5);
  for (const { card } of held) expect(card).toBeCloseTo(held[0]?.card ?? NaN, 0);
  return frames;
}

/**
 * `card`'s height in each frame from one taken before `act` starts, while it runs with the clock
 * held, then for `ms` more with it running. Held, the motion has not taken the card anywhere: every
 * frame shows it as it was.
 */
export async function heldHeights(
  page: Page,
  card: Locator,
  act: () => Promise<void>,
  ms = RECORDED_MS,
): Promise<number[]> {
  const now = await holdClock(page);
  const recording = await record(
    await card.evaluateHandle((element) => () => ({
      height: element.getBoundingClientRect().height,
      at: Date.now(),
    })),
  );
  await act();
  const frames = await releaseClock(page, recording, now, ms);
  const all = JSON.stringify(frames.map(({ height }) => Math.round(height * 10) / 10));
  const held = frames.filter(({ at }) => at === now);
  expect(held.length, all).toBeGreaterThanOrEqual(5);
  for (const { height } of held) expect(height, all).toBeCloseTo(held[0]?.height ?? NaN, 0);
  return frames.map(({ height }) => height);
}

/** Holds the page's clock at its time, which it answers, once the engine has read it. */
async function holdClock(page: Page): Promise<number> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now);
  // The engine reads the clock once a frame.
  await nextFrames(page);
  return now;
}

/** Five frames on, lets the clock run from `now` and answers every frame recorded `ms` later. */
async function releaseClock<T>(
  page: Page,
  recording: Recording<T>,
  now: number,
  ms: number,
): Promise<T[]> {
  await recording.frames(5);
  await page.clock.setSystemTime(now);
  return recording.end(ms);
}

interface Recording<T> {
  /** Resolves once `count` more frames are recorded. */
  readonly frames: (count: number) => Promise<void>;
  /** Records `ms` more, then answers every frame recorded, the first one taken as it started. */
  readonly end: (ms: number) => Promise<T[]>;
}

/**
 * Records what `sample` answers once a frame. Its first frame is taken before this resolves, so
 * an action awaited after it comes after that frame: a recording started without waiting may
 * begin after the action, and miss what the action did. A sample that throws ends the recording
 * with its error.
 */
async function record<T>(sample: JSHandle<() => T>): Promise<Recording<T>> {
  const recorder = await sample.evaluateHandle((sampled) => {
    const frames = [sampled()];
    const waiting: { readonly until: number; readonly resolve: () => void }[] = [];
    let stop = Infinity;
    let settle: (failure?: unknown) => void = () => undefined;
    const done = new Promise<typeof frames>((resolve, reject) => {
      settle = (failure) => {
        if (failure === undefined) resolve(frames);
        else reject(failure as Error);
      };
    });
    const frame = (): void => {
      try {
        frames.push(sampled());
      } catch (error) {
        settle(error);
        return;
      }
      for (const each of waiting.filter(({ until }) => frames.length >= until)) each.resolve();
      if (performance.now() >= stop) settle();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return {
      frames: (count: number): Promise<unknown> =>
        Promise.race([
          new Promise<void>((resolve) => {
            waiting.push({ until: frames.length + count, resolve });
          }),
          done,
        ]),
      end: (ms: number): Promise<typeof frames> => {
        stop = performance.now() + ms;
        return done;
      },
    };
  });
  return {
    frames: async (count) => {
      await recorder.evaluate((recording, more) => recording.frames(more), count);
    },
    end: (ms) => recorder.evaluate((recording, more) => recording.end(more), ms),
  };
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
