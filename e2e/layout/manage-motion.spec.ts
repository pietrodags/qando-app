// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';

// With motion: it watches the management page's changes as they move.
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

/** How tall `box` is at each frame while `act` runs and for a while after it. */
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

/**
 * The box changed its height by more than a few pixels, over more than a few frames and never by
 * half of it from one frame to the next: it glided, it did not jump.
 */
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

/** Every frame while `act` runs and for a while after it in which `section`'s box clips. */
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
        /** How far below its element a shadow reaches: its offset, blur and spread, if outside. */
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

/**
 * While it glides, what the section holds shows below its moving edge down to the next section and
 * never over it, the shadows of its whole buttons with it.
 */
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
  await toggle(page, 'Elige la fecha final');
  await page.getByRole('radio').last().check();
  await page.getByRole('button', { name: 'Confirmar fecha', exact: true }).click();
  const dialog = page.getByRole('dialog');

  expectGlides(
    await heightsWhile(card(page), () =>
      dialog.getByRole('button', { name: 'Confirmar', exact: true }).click(),
    ),
  );
  await expect(page.getByRole('heading', { name: 'Fecha confirmada' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plazo de votación' })).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Cerrar votación', exact: true }).click();

  expectGlides(
    await heightsWhile(card(page), () =>
      page.getByRole('dialog').getByRole('button', { name: 'Cerrar votación' }).click(),
    ),
  );
  const reopen = page.getByRole('button', { name: 'Reabrir votación', exact: true });
  await expect(reopen).toBeVisible();
  expectGlides(await heightsWhile(card(page), () => reopen.click()));
  await expect(page.getByRole('button', { name: 'Cerrar votación', exact: true })).toBeVisible();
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

test("the options editor's failed save unfolds its notice", async ({ page }) => {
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
