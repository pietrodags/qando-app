// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';

interface Seen {
  readonly opacity: number;
  readonly below: number;
}

interface Moment {
  readonly at: number;
  readonly card: Seen;
  readonly pieces: readonly Seen[];
}

interface Arrival {
  /** The frames the computer drew while the motions were held at their start. */
  readonly drawn: readonly Moment[];
  /** Every 10 ms of the motions, from when the first entered the page. */
  readonly played: readonly Moment[];
}

declare global {
  interface Window {
    playArrival?: () => Arrival;
  }
}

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

/**
 * Holds the motions of a card, and of all it holds, as they enter the page, for `arrival` to play
 * them moment by moment: a busy computer draws too few frames to tell when each one starts.
 */
async function holdArrival(
  page: Page,
  card: string,
  pieces = `${card} > :not(:empty)`,
): Promise<void> {
  await page.addInitScript(
    ({ card, pieces }) => {
      const look = (element: Element): Seen => {
        const { opacity, translate } = getComputedStyle(element);
        const [, y = '0px'] = translate === 'none' ? [] : translate.split(' ');
        return { opacity: Number(opacity), below: parseFloat(y) };
      };
      const moment = (at: number): Moment[] =>
        Array.from(document.querySelectorAll(card), (element) => ({
          at,
          card: look(element),
          pieces: Array.from(document.querySelectorAll(pieces), look),
        }));

      const drawn: Moment[] = [];
      const draw = (at: number): void => {
        drawn.push(...moment(at));
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);

      const entered = new Map<Animation, number>();
      new MutationObserver(() => {
        const now = Number(document.timeline.currentTime);
        const motions = document.querySelector(card)?.getAnimations({ subtree: true }) ?? [];
        for (const motion of motions.filter((motion) => !entered.has(motion))) {
          motion.pause();
          entered.set(motion, now);
        }
      }).observe(document, { attributeFilter: ['class'], childList: true, subtree: true });

      window.playArrival = () => {
        const first = Math.min(...entered.values());
        const played: Moment[] = [];
        for (let at = 0; at <= 2000; at += 10) {
          for (const [motion, since] of entered) motion.currentTime = at - (since - first);
          played.push(...moment(at));
        }
        for (const motion of entered.keys()) {
          motion.currentTime = 0;
          motion.play();
        }
        return { drawn: [...drawn], played };
      };
    },
    { card, pieces },
  );
}

/** The arrival of the card held, which then goes on. */
async function arrival(page: Page): Promise<Arrival> {
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return window.playArrival?.() ?? { drawn: [], played: [] };
  });
}

function expectArrives({ drawn, played }: Arrival, atLeast: number): void {
  // A card drawn before its motion starts would be whole.
  expect(drawn.length).toBeGreaterThan(0);
  for (const { card } of drawn) expect(card.opacity).toBe(0);
  expect(played[0]?.card.opacity).toBe(0);
  expect(played[0]?.card.below).toBeGreaterThan(6);
  expect(played.at(-1)?.card).toEqual({ opacity: 1, below: 0 });

  const shown = (played[0]?.pieces ?? []).map(
    (_, index) => played.find(({ pieces }) => (pieces[index]?.opacity ?? 0) > 0)?.at ?? Number.NaN,
  );
  expect(shown.length).toBeGreaterThanOrEqual(atLeast);
  const apart = shown.slice(1).map((at, index) => at - (shown[index] ?? Number.NaN));
  expect(apart).toEqual(apart.map((_, index) => (index < 5 ? 60 : 0)));

  // Every piece fades in where it stays: only the card moves, so what is placed against a piece's
  // edge (the arrow back beside a title) stays where it is.
  for (const { below } of played.flatMap(({ pieces }) => pieces)) expect(below).toBe(0);
}

// Once, on a computer: phones and tablets are emulated as mobile screens.
test.skip(({ isMobile }) => isMobile, 'once, on a computer');

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test("the results' card fades in rising a little, its pieces one after another", async ({
    page,
  }) => {
    await page.route('**/api/results/**', (route) => route.fulfill({ json: results() }));
    await holdArrival(page, '.card');
    await page.goto(`/results/${'r'.repeat(22)}`);
    await expect(page.locator('.card')).toBeVisible();

    expectArrives(await arrival(page), 3);
    // Arrived: what changes in it from now on does not arrive again.
    await expect(page.locator('.card')).not.toHaveClass(/arriving/);
  });

  test('"Mis eventos" brings its events one after another', async ({ page }) => {
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
    );
    await page.route('**/api/me/events', (route) => route.fulfill({ json: myEvents() }));
    await holdArrival(page, '.card', '.card .list > li');
    await page.goto('/my-events');
    await expect(page.locator('.card')).toBeVisible();

    expectArrives(await arrival(page), 4);
    // The list scrolls on its own: with its rows in place, a short list never grows past its foot
    // while they come, and keeps no fade at its foot afterwards.
    await expect(page.locator('.card')).not.toHaveClass(/arriving/);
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
    await holdArrival(page, 'app-vote-ended');
    await page.goto(`/manage/${id}#t=${'T'.repeat(22)}`);
    await expect(page.getByRole('heading', { name: 'Cena de verano' })).toBeVisible();

    expectArrives(await arrival(page), 3);
  });

  test('the sign-in card brings what its step holds one after another', async ({ page }) => {
    await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
    await holdArrival(page, '.card', '.card .step > :not(:empty)');
    await page.goto('/sign-in');
    await expect(page.locator('.card')).toBeVisible();

    expectArrives(await arrival(page), 3);
  });

  test('a long card brings six pieces in turn and the rest with the sixth', async ({ page }) => {
    await holdArrival(page, '.card');
    await page.goto('/privacy');
    await expect(page.locator('.card')).toBeVisible();

    expectArrives(await arrival(page), 8);
  });
});

// The answers of the app's server take 0.4 to 0.75 s: the spinner would only flash. The wait is
// the same with reduced motion, as a wait is not motion; only the fade is left out.
for (const { motion, title } of [
  { motion: 'no-preference', title: 'fading in' },
  { motion: 'reduce', title: 'whole at once with reduced motion' },
] as const) {
  test.describe(() => {
    test.use({ contextOptions: { reducedMotion: motion } });

    test(`the spinner stays unseen for a second, then shows ${title}`, async ({ page }) => {
      await page.route('**/api/results/**', () => undefined);
      await holdArrival(page, '.loading');
      await page.goto(`/results/${'r'.repeat(22)}`);
      await expect(page.locator('.loading')).toBeVisible();
      const { drawn, played } = await arrival(page);

      for (const { card } of drawn) expect(card.opacity).toBe(0);
      const shown = played.find(({ card }) => card.opacity > 0);
      expect(shown?.at).toBeGreaterThanOrEqual(1000);
      expect(shown?.at).toBeLessThanOrEqual(1010);
      expect(shown?.card.opacity === 1).toBe(motion === 'reduce');
      expect(played.at(-1)?.card.opacity).toBe(1);
    });
  });
}

test('with reduced motion the card and its pieces are there at once', async ({ page }) => {
  await page.route('**/api/results/**', (route) => route.fulfill({ json: results() }));
  await holdArrival(page, '.card');
  await page.goto(`/results/${'r'.repeat(22)}`);
  await expect(page.locator('.card')).toBeVisible();

  const { drawn } = await arrival(page);
  expect(drawn.length).toBeGreaterThan(0);
  for (const { card, pieces } of drawn) {
    for (const seen of [card, ...pieces]) expect(seen).toEqual({ opacity: 1, below: 0 });
  }
});
