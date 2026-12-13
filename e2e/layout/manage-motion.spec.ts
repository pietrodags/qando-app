// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { expectShadowRoomUnderArrows } from './card-frames.js';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** How long the frames are recorded for: a dialog closing, the API's answer and 0.4 s of motion. */
const RECORDED_MS = 1500;

const july6 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null };
const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };

const event = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [july6, july10],
  confirmedOption: null,
  voters: 2,
  recommendedOptionIds: [july10.id],
  participationId: 'k'.repeat(22),
  resultsId: 'r'.repeat(22),
  emails: [],
};

const api = `**/api/events/${event.participationId}`;

async function open(page: Page, shown: object = event): Promise<void> {
  // A clock that runs from that day: the motion counts its time by the clock, so a clock stopped
  // at a time would hold it at its start. The deadline, 1 July, is any day from then.
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00Z'));
  await page.route(api, (route) => route.fulfill({ json: shown }));
  await page.goto(`/manage/${event.participationId}#t=${'T'.repeat(22)}`);
  await expect(page.getByRole('heading', { level: 1, name: event.title })).toBeVisible();
}

function card(page: Page): Locator {
  return page.locator('article.card');
}

/** Presses the heading of the section `name` and waits for its motion to end. */
async function toggle(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(600);
}

async function heightsWhile(box: Locator, act: () => Promise<void>): Promise<number[]> {
  const recording = box.evaluate(
    (element, ms) =>
      new Promise<number[]>((resolve) => {
        const heights: number[] = [];
        const start = performance.now();
        const frame = (): void => {
          heights.push(element.getBoundingClientRect().height);
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else resolve(heights);
        };
        requestAnimationFrame(frame);
      }),
    RECORDED_MS,
  );
  await act();
  return recording;
}

function expectGlides(heights: readonly number[]): void {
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

async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame += 1) await new Promise(requestAnimationFrame);
  });
}

/**
 * The card's height in each frame while `act` runs with the clock held, then for `ms` more with it
 * running. Held, the motion has not taken the card anywhere: every frame shows it as it was.
 */
async function heldWhile(
  page: Page,
  act: () => Promise<void>,
  ms = RECORDED_MS,
): Promise<number[]> {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now);
  // The engine reads the clock once a frame.
  await nextFrames(page);
  const recording = card(page).evaluate(
    (element, { recorded, held }) =>
      new Promise<{ height: number; at: number }[]>((resolve) => {
        const frames: { height: number; at: number }[] = [];
        let released = NaN;
        const frame = (): void => {
          frames.push({ height: element.getBoundingClientRect().height, at: Date.now() });
          if (Number.isNaN(released) && Date.now() !== held) released = performance.now();
          if (performance.now() - released > recorded) resolve(frames);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
    { recorded: ms, held: now },
  );
  await act();
  await nextFrames(page);
  await page.clock.setSystemTime(now);
  const frames = await recording;
  const all = JSON.stringify(frames.map(({ height }) => Math.round(height * 10) / 10));
  const held = frames.filter(({ at }) => at === now);
  expect(held.length, all).toBeGreaterThan(5);
  for (const { height } of held) expect(height, all).toBeCloseTo(held[0]?.height ?? NaN, 0);
  return frames.map(({ height }) => height);
}

/**
 * The card's last move is too small to see: nothing jumps as what unfolds ends. Not for what
 * folds, which plays the unfolding backwards and so ends at its fastest.
 */
function expectEndsStill(heights: readonly number[]): void {
  const steps = heights
    .slice(1)
    .map((height, place) => height - (heights[place] ?? 0))
    .filter((step) => Math.abs(step) > 0.01);
  expect(Math.abs(steps.at(-1) ?? 0), JSON.stringify(heights.map(Math.round))).toBeLessThan(2);
}

async function askToConfirm(page: Page): Promise<Locator> {
  await toggle(page, 'Elige la fecha final');
  await page.getByRole('radio').last().check();
  await page.getByRole('button', { name: 'Confirmar fecha', exact: true }).click();
  return page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true });
}

/** A frame in which the box that a section glides (`.content`'s) clips what it holds. */
interface Clipped {
  /** Where what the box holds stops showing. */
  readonly shown: number;
  /** Where the next section starts, its divider. */
  readonly next: number;
  /**
   * The lowest that a button wholly above the box's bottom edge reaches with its shadow, down to
   * the next section at most: what is past it is not the section's to draw.
   */
  readonly shadows: number;
  /** How many of the elements it holds clip themselves. */
  readonly cut: number;
  /**
   * How far past the next section's line the shadow of a button wholly shown reaches, at most
   * (negative: clear of it).
   */
  readonly past: number;
}

async function clipsWhile(section: Locator, act: () => Promise<void>): Promise<Clipped[]> {
  const recording = section.evaluate(
    (host, ms) =>
      new Promise<Clipped[]>((resolve, reject) => {
        const box = host.querySelector('.content')?.parentElement;
        const sections = [...document.querySelectorAll('app-manage-section')];
        const next = sections[sections.indexOf(host) + 1];
        if (!box || !next) {
          reject(new Error('No box, or no section after it'));
          return;
        }
        const below = (shadow: string): number => {
          if (shadow.includes('inset')) return 0;
          const [, y = 0, blur = 0, spread = 0] = (shadow.match(/-?[\d.]+px/g) ?? []).map(
            parseFloat,
          );
          return Math.max(0, y + blur + spread);
        };
        const frames: Clipped[] = [];
        const start = performance.now();
        const frame = (): void => {
          const clip = getComputedStyle(box).clipPath;
          if (clip.startsWith('inset(')) {
            // `inset()` as computed: one to four lengths, the third (or the first) the bottom's.
            const insets = (clip.match(/-?[\d.]+px/g) ?? []).map(parseFloat);
            const bottom = (insets.length >= 3 ? insets[2] : insets[0]) ?? NaN;
            const edge = box.getBoundingClientRect().bottom;
            const followed = next.getBoundingClientRect().top;
            const shadows = [...box.querySelectorAll('button')]
              .map((button) => ({ button, drawn: button.getBoundingClientRect() }))
              .filter(({ drawn }) => drawn.width > 0 && drawn.bottom <= edge)
              .map(({ button, drawn }) =>
                Math.min(
                  followed,
                  drawn.bottom +
                    Math.max(
                      0,
                      ...getComputedStyle(button)
                        .boxShadow.split(/,(?![^(]*\))/)
                        .map(below),
                    ),
                ),
              );
            const past = [...box.querySelectorAll('button')]
              .map((button) => ({ button, drawn: button.getBoundingClientRect() }))
              .filter(({ drawn }) => drawn.width > 0 && drawn.bottom <= edge - bottom)
              .map(
                ({ button, drawn }) =>
                  drawn.bottom +
                  Math.max(
                    0,
                    ...getComputedStyle(button)
                      .boxShadow.split(/,(?![^(]*\))/)
                      .map(below),
                  ) -
                  followed,
              );
            frames.push({
              past: Math.max(-100, ...past),
              shown: edge - bottom,
              next: followed,
              shadows: Math.max(edge, ...shadows),
              cut: [...box.querySelectorAll('*')].filter(
                (element) => getComputedStyle(element).clipPath !== 'none',
              ).length,
            });
          }
          if (performance.now() - start < ms) requestAnimationFrame(frame);
          else resolve(frames);
        };
        requestAnimationFrame(frame);
      }),
    RECORDED_MS,
  );
  await act();
  return recording;
}

function expectShownToNext(frames: readonly Clipped[]): void {
  const all = JSON.stringify(frames);
  expect(frames.length, all).toBeGreaterThan(5);
  for (const { shown, next, shadows, cut } of frames) {
    expect(cut, all).toBe(0);
    expect(shown, all).toBeLessThanOrEqual(next + 0.5);
    expect(shadows, all).toBeLessThanOrEqual(shown + 0.5);
  }
}

test('a section unfolds as it opens and folds as it closes, the card gliding with it', async ({
  page,
}) => {
  await open(page);
  const links = page.getByRole('button', { name: 'Enlaces', exact: true });

  expectGlides(await heightsWhile(card(page), () => links.click()));
  await expect(page.getByText('Para votar', { exact: true })).toBeVisible();
  expectGlides(await heightsWhile(card(page), () => links.click()));
  await expect(page.getByText('Para votar', { exact: true })).toBeHidden();
});

test('the confirmed date takes the place of the choice as the deadline folds', async ({ page }) => {
  await open(page);
  await page.route(`${api}/confirmation`, (route) =>
    route.fulfill({
      json: { ...event, state: 'confirmed', confirmedOption: july10, recommendedOptionIds: [] },
    }),
  );
  const confirm = await askToConfirm(page);

  const heights = await heldWhile(page, async () => {
    await confirm.click();
    await expect(page.getByRole('heading', { name: 'Fecha confirmada' })).toBeAttached();
  });
  expectGlides(heights);
  await expect(page.getByRole('heading', { name: 'Fecha confirmada' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plazo de votación' })).toHaveCount(0);
});

test('a confirmation refused as the options changed unfolds its notice over the options', async ({
  page,
}) => {
  await open(page);
  await page.route(`${api}/confirmation`, (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: 'OPTIONS_CHANGED', message: 'The options changed', details: [] } },
    }),
  );
  const confirm = await askToConfirm(page);
  const notice = page.getByText('las opciones han cambiado', { exact: false });

  const heights = await heldWhile(page, async () => {
    await confirm.click();
    await expect(notice).toBeAttached();
  });
  expectGlides(heights);
  expectEndsStill(heights);
  await expect(notice).toBeVisible();
});

test('a confirmation held back by the rate limit unfolds its wait, which folds as the wait ends', async ({
  page,
}) => {
  await open(page);
  await page.route(`${api}/confirmation`, (route) =>
    route.fulfill({
      status: 429,
      headers: { 'Retry-After': '1' },
      json: { error: { code: 'RATE_LIMITED', message: 'Too many requests', details: [] } },
    }),
  );
  const confirm = await askToConfirm(page);
  const wait = page.getByText('Hay demasiadas visitas', { exact: false });

  // The wait's second, then its fold.
  const heights = await heldWhile(
    page,
    async () => {
      await confirm.click();
      await expect(wait).toBeAttached();
    },
    RECORDED_MS + 1000,
  );
  const all = JSON.stringify(heights.map(Math.round));
  expect(Math.max(...heights) - (heights[0] ?? NaN), all).toBeGreaterThan(10);
  // Nothing under it moves up as it starts to unfold nor as it ends folding.
  expect(Math.min(...heights), all).toBeGreaterThan((heights[0] ?? NaN) - 0.5);
  expect(heights.at(-1), all).toBeCloseTo(heights[0] ?? NaN, 0);
  await expect(wait).toHaveCount(0);
});

test('a confirmation that failed unfolds its notice under the button', async ({ page }) => {
  await open(page);
  await page.route(`${api}/confirmation`, (route) => route.fulfill({ status: 500, json: {} }));
  const confirm = await askToConfirm(page);
  const failed = page.getByText('No se ha podido confirmar la fecha', { exact: false });

  const heights = await heldWhile(page, async () => {
    await confirm.click();
    await expect(failed).toBeAttached();
  });
  expectGlides(heights);
  expectEndsStill(heights);
  await expect(failed).toBeVisible();
});

test("a deadline after the first option unfolds the deadline's warning", async ({ page }) => {
  await open(page);
  await toggle(page, 'Plazo de votación');
  const warning = page.getByText('la votación cierra después de la primera fecha', {
    exact: false,
  });

  const heights = await heldWhile(page, async () => {
    await page.getByLabel('Día', { exact: true }).selectOption('10');
    await expect(warning).toBeAttached();
  });
  expectGlides(heights);
  expectEndsStill(heights);
  await expect(warning).toBeVisible();
});

test('closing and reopening voting glide the card to its new height', async ({ page }) => {
  await open(page);
  await page.route(`${api}/close`, (route) =>
    route.fulfill({ json: { ...event, state: 'closed', deadline: '2026-06-15' } }),
  );
  await page.route(`${api}/deadline`, (route) => {
    const { deadline } = route.request().postDataJSON() as { deadline: string };
    return route.fulfill({ json: { ...event, deadline } });
  });
  await toggle(page, 'Plazo de votación');
  const close = page.getByRole('button', { name: 'Cerrar votación', exact: true });
  await close.click();
  const reopen = page.getByRole('button', { name: 'Reabrir votación', exact: true });

  expectGlides(
    await heldWhile(page, async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Cerrar votación' }).click();
      await expect(reopen).toBeAttached();
    }),
  );
  expectGlides(
    await heldWhile(page, async () => {
      await reopen.click();
      await expect(close).toBeAttached();
    }),
  );
  await expect(close).toBeVisible();
});

test('a notice unfolds in its section as it comes', async ({ page }) => {
  await open(page);
  await page.route(`${api}/close`, (route) => route.abort());
  await toggle(page, 'Plazo de votación');
  await page.getByRole('button', { name: 'Cerrar votación', exact: true }).click();

  expectGlides(
    await heightsWhile(card(page), () =>
      page.getByRole('dialog').getByRole('button', { name: 'Cerrar votación' }).click(),
    ),
  );
  await expect(
    page.getByText('No se ha podido cerrar la votación', { exact: false }),
  ).toBeVisible();
});

test("an email's retry glides the card as its button goes, and its failure unfolds", async ({
  page,
}) => {
  await open(page, { ...event, emails: [{ type: 'summary', status: 'failed' }] });
  let answers = 0;
  await page.route(`${api}/emails/summary/retry`, (route) => {
    answers += 1;
    return answers === 1
      ? route.abort()
      : route.fulfill({ json: { type: 'summary', status: 'pending' } });
  });
  await page.waitForTimeout(600);
  const retry = page.getByRole('button', { name: 'Reintentar', exact: true });

  expectGlides(await heightsWhile(card(page), () => retry.click()));
  await expect(page.getByRole('alert')).toBeVisible();
  expectGlides(await heightsWhile(card(page), () => retry.click()));
  await expect(retry).toHaveCount(0);
});

test('a cancellation that did not get through unfolds its notice under the trash', async ({
  page,
}) => {
  await open(page);
  await page.route(api, (route) =>
    route.request().method() === 'DELETE' ? route.abort() : route.fallback(),
  );
  await page.getByRole('button', { name: 'Cancelar evento' }).click();

  expectGlides(
    await heightsWhile(card(page), () =>
      page.getByRole('dialog').getByRole('button', { name: 'Cancelar evento' }).click(),
    ),
  );
});

test("the options editor's failed save unfolds its notice, a shadow's room under the arrows", async ({
  page,
}) => {
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00Z'));
  // Without votes: the options can be edited.
  await page.route(api, (route) => route.fulfill({ json: { ...event, voters: 0 } }));
  await page.route(`${api}/options`, (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await page.goto(`/manage/${event.participationId}#t=${'T'.repeat(22)}`);
  await expect(page.getByRole('heading', { level: 1, name: event.title })).toBeVisible();
  await toggle(page, 'Elige la fecha final');
  await page.getByRole('link', { name: 'Editar opciones' }).click();
  await stepsSettled(page);
  const save = currentStep(page).getByRole('button', { name: 'Guardar opciones', exact: true });

  expectGlides(await heightsWhile(currentStep(page), () => save.click()));
  await expect(currentStep(page).getByRole('alert')).toBeVisible();
  await expectShadowRoomUnderArrows(page, currentStep(page).locator('.failure'));
});

test('a section that glides shows what it holds down to the next one, never over it', async ({
  page,
}) => {
  await open(page);
  await page.route(`${api}/close`, (route) =>
    route.fulfill({ json: { ...event, state: 'closed', deadline: '2026-06-15' } }),
  );
  await page.route(`${api}/deadline`, (route) => {
    const { deadline } = route.request().postDataJSON() as { deadline: string };
    return route.fulfill({ json: { ...event, deadline } });
  });
  await toggle(page, 'Plazo de votación');
  const section = page
    .locator('app-manage-section')
    .filter({ has: page.getByRole('button', { name: 'Plazo de votación', exact: true }) });
  await page.getByRole('button', { name: 'Cerrar votación', exact: true }).click();

  expectShownToNext(
    await clipsWhile(section, () =>
      page.getByRole('dialog').getByRole('button', { name: 'Cerrar votación' }).click(),
    ),
  );
  const reopen = page.getByRole('button', { name: 'Reabrir votación', exact: true });
  await expect(reopen).toBeVisible();
  expectShownToNext(await clipsWhile(section, () => reopen.click()));
});

test("an open section's buttons cast their shadows clear of the next section's line", async ({
  page,
}) => {
  await open(page);
  await page.route(`${api}/close`, (route) =>
    route.fulfill({ json: { ...event, state: 'closed', deadline: '2026-06-15' } }),
  );
  await page.route(`${api}/deadline`, (route) => {
    const { deadline } = route.request().postDataJSON() as { deadline: string };
    return route.fulfill({ json: { ...event, deadline } });
  });
  await toggle(page, 'Elige la fecha final');
  await toggle(page, 'Plazo de votación');
  const past = await page.evaluate(() => {
    const below = (shadow: string): number => {
      if (shadow.includes('inset')) return 0;
      const [, y = 0, blur = 0, spread = 0] = (shadow.match(/-?[\d.]+px/g) ?? []).map(parseFloat);
      return Math.max(0, y + blur + spread);
    };
    const sections = [...document.querySelectorAll('app-manage-section')];
    return sections.slice(0, -1).flatMap((section, place) => {
      const line = sections[place + 1]?.getBoundingClientRect().top ?? NaN;
      return [...section.querySelectorAll('.body button')]
        .map((button) => ({ button, drawn: button.getBoundingClientRect() }))
        .filter(({ drawn }) => drawn.width > 0)
        .map(
          ({ button, drawn }) =>
            drawn.bottom +
            Math.max(
              0,
              ...getComputedStyle(button)
                .boxShadow.split(/,(?![^(]*\))/)
                .map(below),
            ) -
            line,
        );
    });
  });
  expect(past.length).toBeGreaterThan(2);
  for (const reach of past) expect(reach, JSON.stringify(past)).toBeLessThanOrEqual(0);
});

test("a section that glides by a line keeps its buttons' shadows clear of the next section's line", async ({
  page,
}) => {
  // On a phone the second button comes in a row of its own, from behind the line.
  test.skip(
    (page.viewportSize()?.width ?? 0) < 650,
    'the buttons share a row only on wider screens',
  );
  await open(page);
  await page.route(`${api}/close`, (route) =>
    route.fulfill({ json: { ...event, state: 'closed', deadline: '2026-06-15' } }),
  );
  await page.route(`${api}/deadline`, (route) => {
    const { deadline } = route.request().postDataJSON() as { deadline: string };
    return route.fulfill({ json: { ...event, deadline } });
  });
  await toggle(page, 'Plazo de votación');
  const section = page
    .locator('app-manage-section')
    .filter({ has: page.getByRole('button', { name: 'Plazo de votación', exact: true }) });
  await page.getByRole('button', { name: 'Cerrar votación', exact: true }).click();
  const closing = await clipsWhile(section, () =>
    page.getByRole('dialog').getByRole('button', { name: 'Cerrar votación' }).click(),
  );
  const reopen = page.getByRole('button', { name: 'Reabrir votación', exact: true });
  await expect(reopen).toBeVisible();
  const reopening = await clipsWhile(section, () => reopen.click());
  const reaches = [...closing, ...reopening].map(({ past: reach }) => reach);
  expect(Math.max(...reaches), JSON.stringify(reaches)).toBeLessThanOrEqual(0.5);
});
