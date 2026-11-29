// How a page's card arrives, as the browser draws it frame by frame: it fades in rising a little,
// its pieces come in one after another (at most six in turn, the rest with the sixth), and a
// page loading shows its spinner only when the wait is long; with reduced motion everything is
// there at once.
// It runs once, on a computer's screen; the API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';

/** What a frame drew of an element: when, how opaque, and how far below its place. */
interface Seen {
  readonly at: number;
  readonly opacity: number;
  readonly below: number;
}

/** Each frame, from the page's first, what each name's selector finds; frames without it left out. */
type Frames = Record<string, Seen[][]>;

declare global {
  interface Window {
    arrivalFrames?: Frames;
    enteredAt?: number;
  }
}

/** Results of one winning day, shaped as the API answers them. */
function results() {
  return {
    title: 'Cena de verano',
    timeZone: 'Europe/Madrid',
    final: false,
    outcome: 'one',
    voters: 3,
    attending: 3,
    notAttending: 0,
    winnersListed: true,
    winners: [
      {
        option: { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null },
        preferred: 2,
        available: 1,
        unavailable: 0,
      },
    ],
    alternatives: [],
    confirmedOption: null,
  };
}

/** Four events of the account, shaped as the API answers them. */
function myEvents() {
  return Array.from({ length: 4 }, (_, n) => ({
    id: `event${String(n).padStart(2, '0')}`,
    title: `Evento ${String(n + 1)}`,
    state: 'open',
    deadline: '2026-12-01',
    voters: n,
    createdAt: '2026-11-01T10:00:00.000Z',
  }));
}

/** Records, from before the page loads, what `selectors` find in each frame. */
async function recordFrames(page: Page, selectors: Record<string, string>): Promise<void> {
  await page.addInitScript((selectors) => {
    const frames: Frames = {};
    window.arrivalFrames = frames;
    const look = (at: number): void => {
      for (const [name, selector] of Object.entries(selectors)) {
        const seen = Array.from(document.querySelectorAll(selector), (element) => {
          const { opacity, translate } = getComputedStyle(element);
          const [, y = '0px'] = translate === 'none' ? [] : translate.split(' ');
          return { at, opacity: Number(opacity), below: parseFloat(y) };
        });
        if (seen.length > 0) (frames[name] ??= []).push(seen);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, selectors);
}

/**
 * When a selector first finds an element in the page, on the clock of the page's animations and
 * frames. The first frame that records it may come long after, on a busy computer, so a wait that
 * starts as it enters is counted from here. The animations' clock, not `performance.now()`: an
 * animation starts at its frame's time, which `performance.now()` has passed by the time the page
 * has put the element in; the animations' clock never runs ahead of that frame.
 */
async function recordEntry(page: Page, selector: string): Promise<void> {
  await page.addInitScript((selector) => {
    const observer = new MutationObserver(() => {
      if (document.querySelector(selector) === null) return;
      const now = document.timeline.currentTime;
      window.enteredAt = typeof now === 'number' ? now : Number.NaN;
      observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  }, selector);
}

/** The frames recorded until now, once what arrives has had time to settle. */
async function framesSettled(page: Page): Promise<Frames> {
  await page.waitForTimeout(1500);
  return page.evaluate(() => window.arrivalFrames ?? {});
}

/** The frames of the one element a name finds. */
function one(frames: Frames, name: string): Seen[] {
  return (frames[name] ?? []).map(([seen]) => seen).filter((seen) => seen !== undefined);
}

/** When each element a name finds first shows, in the order they stand on the page. */
function firstShown(frames: Frames, name: string): number[] {
  const all = frames[name] ?? [];
  const count = all.at(-1)?.length ?? 0;
  return Array.from({ length: count }, (_, index) => {
    const shown = all.find((frame) => (frame[index]?.opacity ?? 0) > 0.05);
    return shown?.[index]?.at ?? Number.NaN;
  });
}

/**
 * Every piece fades in where it stays: only the card moves, so what is placed against a piece's
 * edge (the arrow back beside a title) stays where it is.
 */
function expectInPlace(frames: Frames, name: string): void {
  for (const frame of frames[name] ?? []) {
    for (const seen of frame) expect(seen.below).toBe(0);
  }
}

/** It came in from unseen and below its place, and stands whole where it stays. */
function expectArrived(seen: readonly Seen[]): void {
  const [first] = seen;
  expect(first?.opacity, JSON.stringify(seen.slice(0, 3))).toBeLessThan(0.5);
  expect(first?.below).toBeGreaterThan(6);
  expect(seen.at(-1)).toMatchObject({ opacity: 1, below: 0 });
}

// Once, on a computer: phones and tablets are emulated as mobile screens.
test.skip(({ isMobile }) => isMobile, 'once, on a computer');

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test("the results' card fades in rising a little, its pieces one after another", async ({
    page,
  }) => {
    await page.route('**/api/results/**', (route) => route.fulfill({ json: results() }));
    await recordFrames(page, { card: '.card', pieces: '.card > :not(:empty)' });
    await page.goto(`/results/${'r'.repeat(22)}`);
    await expect(page.locator('.card')).toBeVisible();
    const frames = await framesSettled(page);

    expectArrived(one(frames, 'card'));
    const shown = firstShown(frames, 'pieces');
    expect(shown.length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < Math.min(shown.length, 6); index++) {
      const apart = (shown[index] ?? 0) - (shown[index - 1] ?? 0);
      expect(apart, `piece ${String(index + 1)}`).toBeGreaterThanOrEqual(40);
      expect(apart, `piece ${String(index + 1)}`).toBeLessThanOrEqual(85);
    }
    expectInPlace(frames, 'pieces');
    // Arrived: what changes in it from now on does not arrive again.
    await expect(page.locator('.card')).not.toHaveClass(/arriving/);
  });

  test('"Mis eventos" brings its events one after another', async ({ page }) => {
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
    );
    await page.route('**/api/me/events', (route) => route.fulfill({ json: myEvents() }));
    await recordFrames(page, { card: '.card', pieces: '.card .list > li' });
    await page.goto('/my-events');
    await expect(page.locator('.card')).toBeVisible();
    const frames = await framesSettled(page);

    expectArrived(one(frames, 'card'));
    const shown = firstShown(frames, 'pieces');
    expect(shown).toHaveLength(4);
    for (let index = 1; index < shown.length; index++) {
      const apart = (shown[index] ?? 0) - (shown[index - 1] ?? 0);
      expect(apart, `event ${String(index + 1)}`).toBeGreaterThanOrEqual(40);
      expect(apart, `event ${String(index + 1)}`).toBeLessThanOrEqual(85);
    }
    // The list scrolls on its own: with its rows in place, a short list never grows past its foot
    // while they come, and keeps no fade at its foot afterwards.
    expectInPlace(frames, 'pieces');
    await expect(page.locator('.list')).not.toHaveClass(/more-below/);
  });

  test("the management page's cancelled card brings its pieces in turn, the page's own last", async ({
    page,
  }) => {
    const id = 'k'.repeat(22);
    await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
    await page.route(`**/api/events/${id}`, (route) =>
      route.fulfill({
        status: 410,
        json: {
          error: {
            code: 'EVENT_CANCELLED',
            message: 'Cancelled',
            details: [],
            title: 'Cena de verano',
          },
        },
      }),
    );
    await recordFrames(page, { card: 'app-vote-ended', pieces: 'app-vote-ended > :not(:empty)' });
    await page.goto(`/manage/${id}#t=${'T'.repeat(22)}`);
    await expect(page.getByRole('heading', { name: 'Cena de verano' })).toBeVisible();
    const frames = await framesSettled(page);

    expectArrived(one(frames, 'card'));
    const shown = firstShown(frames, 'pieces');
    expect(shown.length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < shown.length; index++) {
      const apart = (shown[index] ?? 0) - (shown[index - 1] ?? 0);
      expect(apart, `piece ${String(index + 1)}`).toBeGreaterThanOrEqual(40);
      expect(apart, `piece ${String(index + 1)}`).toBeLessThanOrEqual(85);
    }
    // Its title's row holds the arrow back where the page gives one: it stays where it is.
    expectInPlace(frames, 'pieces');
  });

  test('the sign-in card brings what its step holds one after another', async ({ page }) => {
    await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
    await recordFrames(page, { card: '.card', pieces: '.card .step > :not(:empty)' });
    await page.goto('/sign-in');
    await expect(page.locator('.card')).toBeVisible();
    const frames = await framesSettled(page);

    expectArrived(one(frames, 'card'));
    const shown = firstShown(frames, 'pieces');
    expect(shown.length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < Math.min(shown.length, 6); index++) {
      const apart = (shown[index] ?? 0) - (shown[index - 1] ?? 0);
      expect(apart, `piece ${String(index + 1)}`).toBeGreaterThanOrEqual(40);
      expect(apart, `piece ${String(index + 1)}`).toBeLessThanOrEqual(85);
    }
    expectInPlace(frames, 'pieces');
  });

  test('a long card brings six pieces in turn and the rest with the sixth', async ({ page }) => {
    await recordFrames(page, { card: '.card', pieces: '.card > :not(:empty)' });
    await page.goto('/privacy');
    await expect(page.locator('.card')).toBeVisible();
    const frames = await framesSettled(page);

    expectArrived(one(frames, 'card'));
    const shown = firstShown(frames, 'pieces');
    expect(shown.length).toBeGreaterThan(7);
    const sixth = shown[5] ?? 0;
    expect(sixth - (shown[0] ?? 0)).toBeGreaterThanOrEqual(5 * 40);
    for (const [index, at] of shown.slice(6).entries()) {
      expect(Math.abs(at - sixth), `piece ${String(index + 7)}`).toBeLessThanOrEqual(20);
    }
  });
});

// The answers of the app's server take 0.4 to 0.75 s: the spinner would only flash. The wait is
// the same with reduced motion, as a wait is not motion; only the fade is left out.
for (const { motion, title } of [
  { motion: 'no-preference', title: 'with motion' },
  { motion: 'reduce', title: 'with reduced motion' },
] as const) {
  test.describe(`the spinner, ${title}`, () => {
    test.use({ contextOptions: { reducedMotion: motion } });

    test('it stays unseen when the answer comes within a second', async ({ page }) => {
      await page.route('**/api/results/**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 800));
        await route.fulfill({ json: results() });
      });
      await recordFrames(page, { loading: '.loading' });
      await page.goto(`/results/${'r'.repeat(22)}`);
      await expect(page.locator('.card')).toBeVisible();
      const frames = await framesSettled(page);

      const loading = one(frames, 'loading');
      expect(loading.length).toBeGreaterThan(0);
      expect(Math.max(...loading.map(({ opacity }) => opacity))).toBe(0);
    });

    test(`it shows once the wait passes 1 s, ${motion === 'reduce' ? 'whole at once' : 'fading in'}`, async ({
      page,
    }) => {
      await page.route('**/api/results/**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2200));
        await route.fulfill({ json: results() });
      });
      await recordFrames(page, { loading: '.loading' });
      await recordEntry(page, '.loading');
      await page.goto(`/results/${'r'.repeat(22)}`);
      await expect(page.locator('.loading')).toBeVisible();
      await page.waitForTimeout(1600);
      const loading = one(await page.evaluate(() => window.arrivalFrames ?? {}), 'loading');
      const entered = await page.evaluate(() => window.enteredAt ?? Number.NaN);

      const shown = loading.find(({ opacity }) => opacity > 0.05);
      expect((shown?.at ?? 0) - entered).toBeGreaterThanOrEqual(980);
      expect(shown?.opacity === 1).toBe(motion === 'reduce');
      expect(loading.at(-1)?.opacity).toBe(1);
    });
  });
}

test('with reduced motion the card and its pieces are there at once', async ({ page }) => {
  await page.route('**/api/results/**', (route) => route.fulfill({ json: results() }));
  await recordFrames(page, { card: '.card', pieces: '.card > :not(:empty)' });
  await page.goto(`/results/${'r'.repeat(22)}`);
  await expect(page.locator('.card')).toBeVisible();
  const frames = await framesSettled(page);

  for (const frame of [...(frames.card ?? []), ...(frames.pieces ?? [])]) {
    for (const seen of frame) expect(seen).toMatchObject({ opacity: 1, below: 0 });
  }
});
