import { expect, type Page, test } from '@playwright/test';
import { expectGlides, framesWhile, heldHeights, nextFrames, recordWhile } from './card-frames.js';

/**
 * A step's card 100 px tall, with a line inside it, that comes onto the page a second from now:
 * whatever waits for the card before recording starts that late, after an action that does not.
 */
async function cardComingLate(page: Page): Promise<void> {
  await page.setContent(`<script>
    setTimeout(() => {
      document.body.insertAdjacentHTML(
        'beforeend',
        '<section aria-label="paso 1" style="height: var(--height, 100px)"><p class="line">Una línea</p></section>',
      );
    }, 1000);
  </script>`);
}

/**
 * Makes the card 200 px tall at once, whether it is on the page yet or not, then waits for it and
 * a few frames more, as an action waits for what it brings.
 */
function jump(page: Page): () => Promise<void> {
  return async () => {
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--height', '200px');
    });
    await expect(page.locator('section')).toBeAttached();
    await nextFrames(page);
  };
}

test('heldHeights fails when the card jumps as the action starts, the recording slow to start', async ({
  page,
}) => {
  await cardComingLate(page);

  await expect(heldHeights(page, page.locator('section'), jump(page))).rejects.toThrow(
    /toBeCloseTo/,
  );
});

test('framesWhile fails when the card jumps as the action starts, the recording slow to start', async ({
  page,
}) => {
  await cardComingLate(page);

  await expect(framesWhile(page, '.line', jump(page))).rejects.toThrow(/toBeCloseTo/);
});

/**
 * A step's card that a script glides from 100 px to 200 px in 0.4 s by the clock, as the web's
 * motion does, once the action returned starts it; the page takes 60 ms to draw each frame, as a
 * slow runner does.
 */
async function slowGlide(page: Page): Promise<() => Promise<void>> {
  await page.setContent(`<section aria-label="paso 1" style="height: 100px"><p class="line">Una línea</p></section>
  <script>
    const card = document.querySelector('section');
    let start;
    document.addEventListener('glide', () => {
      start = Date.now();
    });
    const frame = () => {
      const drawn = performance.now() + 60;
      while (performance.now() < drawn);
      if (start !== undefined) {
        card.style.height = String(100 + 100 * Math.min(1, (Date.now() - start) / 400)) + 'px';
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  </script>`);
  return async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('glide')));
  };
}

function between(heights: readonly number[]): Set<number> {
  return new Set(heights.filter((height) => height > 101 && height < 199).map(Math.round));
}

test('heldHeights sees a glide at a frame’s step of its clock, however slowly the page draws', async ({
  page,
}) => {
  const glide = await slowGlide(page);

  const heights = await heldHeights(page, page.locator('section'), glide, 600);

  expect(between(heights).size).toBeGreaterThan(20);
  expect(heights.at(-1)).toBe(200);
});

test('framesWhile sees a glide at a frame’s step of its clock, however slowly the page draws', async ({
  page,
}) => {
  const glide = await slowGlide(page);

  const frames = await framesWhile(page, '.line', glide);

  expect(between(frames.map(({ card }) => card)).size).toBeGreaterThan(20);
  expect(frames.at(-1)?.card).toBe(200);
});

test('expectGlides fails on a glide seen at two places between its ends, each drawn in several frames', () => {
  // `\S*`: the colour's code before the number, when the output is coloured.
  expect(() => {
    expectGlides([100, 100, 130, 130, 130, 170, 170, 170, 200, 200]);
  }).toThrow(/Expected: > \S*5\b/);
});

test('recordWhile records from before the action until its time has passed after it, however long the action takes', async ({
  page,
}) => {
  await page.setContent('<section style="height: var(--height, 100px)"></section>');
  const toHeight = (px: number, inMs = 0): Promise<void> =>
    page.evaluate(
      ([value, delay]) => {
        setTimeout(() => {
          document.documentElement.style.setProperty('--height', `${String(value)}px`);
        }, delay);
      },
      [px, inMs] as const,
    );

  const height = await page
    .locator('section')
    .evaluateHandle((section) => () => section.getBoundingClientRect().height);

  const heights = await recordWhile(
    height,
    async () => {
      await toHeight(200);
      await page.waitForTimeout(1000);
      await toHeight(300);
      await toHeight(400, 150);
    },
    300,
  );

  expect(heights[0]).toBe(100);
  expect(heights).toContain(200);
  expect(heights).toContain(300);
  expect(heights.at(-1)).toBe(400);
});
