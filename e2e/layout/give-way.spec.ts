// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';

// With motion: it watches a card take the place of another.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const participationId = 'p'.repeat(22);
const july6 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null };

interface Card {
  readonly top: number;
  readonly opacity: number;
}

interface Frame {
  readonly going: Card | null;
  readonly coming: Card | null;
  /** The opacity, in the card that comes, of its first words; 0 where they come with it. */
  readonly words: number;
  /** How far down the page is scrolled. */
  readonly scroll: number;
}

/** Each frame from before `act` to a while after `going` has left the page. */
async function framesWhile(
  page: Page,
  {
    going,
    coming,
    words,
  }: { readonly going: string; readonly coming: string; readonly words?: string },
  act: () => Promise<void>,
): Promise<Frame[]> {
  const recording = page.evaluate(
    (selectors) =>
      new Promise<Frame[]>((resolve) => {
        const card = (selector: string): Card | null => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const top = element.getBoundingClientRect().top + window.scrollY;
          return { top, opacity: Number(getComputedStyle(element).opacity) };
        };
        const frames: Frame[] = [];
        let left = Infinity;
        const frame = (): void => {
          frames.push({
            going: card(selectors.going),
            coming: card(selectors.coming),
            words: selectors.words ? (card(selectors.words)?.opacity ?? 0) : 0,
            scroll: window.scrollY,
          });
          if (!frames.at(-1)?.going) left = Math.min(left, performance.now());
          if (performance.now() - left > 300) resolve(frames);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
    { going, coming, words: words && `${coming} ${words}` },
  );
  await act();
  return recording;
}

function expectRelay(frames: readonly Frame[]): void {
  const together = frames.filter(({ going, coming }) => going && coming);
  expect(together.length).toBeGreaterThan(5);
  for (const [place, { going, coming }] of frames.entries()) {
    const through = (1 - (going?.opacity ?? 0)) * (1 - (coming?.opacity ?? 0));
    expect(through, `the page seen through the cards, frame ${String(place)}`).toBeLessThan(0.1);
  }
  for (const { going, coming, words } of together) {
    const seen = coming?.opacity ?? NaN;
    const mixed = Math.min((going?.opacity ?? NaN) * (1 - seen), seen * words);
    expect(mixed, 'the words of both cards at once').toBeLessThan(0.2);
    // The card may come from a little under its place.
    expect(Math.abs((coming?.top ?? NaN) - (going?.top ?? NaN))).toBeLessThanOrEqual(30.5);
  }
  const scrolls = frames.map(({ scroll }) => scroll);
  expect(scrolls[0]).toBeGreaterThan(0);
  expect(scrolls.at(-1)).toBe(0);
  for (const [place, scroll] of scrolls.entries()) {
    if (place > 0) expect(scroll).toBeLessThanOrEqual(scrolls[place - 1] ?? NaN);
  }
  expect(new Set(scrolls).size).toBeGreaterThan(5);
}

/** A screen too short for the card, scrolled to its end. */
async function scrolledDown(page: Page): Promise<void> {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
}

test.beforeEach(async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
});

test('the event created, "¡Hecho!" takes the place of the wizard, and the wizard its own back', async ({
  page,
}) => {
  await page.route('**/api/events', (route) =>
    route.fulfill({ status: 201, json: { participationId, resultsId: 'r'.repeat(22) } }),
  );
  await page.goto('/new');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page)).toHaveAccessibleName('último paso');
  await currentStep(page).locator('#organizer-name').fill('Ana');
  await stepsSettled(page);
  await scrolledDown(page);
  const cards = { going: 'app-step-stack', coming: 'app-create-done', words: 'h2' };

  expectRelay(
    await framesWhile(page, cards, async () => {
      await currentStep(page).getByRole('button', { name: 'Crear', exact: true }).click();
    }),
  );
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();

  await scrolledDown(page);
  expectRelay(
    await framesWhile(page, { going: cards.coming, coming: '.step.card' }, async () => {
      await page.getByRole('button', { name: 'Crear otro evento' }).click();
    }),
  );
  await expect(currentStep(page).getByLabel('¿Qué organizamos?')).toHaveValue('');
});

test('the vote sent, the thanks take the place of the steps', async ({ page }) => {
  await page.route(`**/api/public/events/${participationId}`, (route) =>
    route.fulfill({
      json: {
        title: 'Cena de verano',
        organizerName: 'Ana',
        note: null,
        deadline: '2026-07-01',
        timeZone: 'Europe/Madrid',
        anonymous: false,
        state: 'open',
        options: [july6],
        confirmedOption: null,
      },
    }),
  );
  await page.route(`**/api/public/events/${participationId}/participations`, (route) =>
    route.fulfill({ status: 201, json: { participationId: randomUUID() } }),
  );
  await page.goto(`/vote/${participationId}`);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await stepsSettled(page);
  await page.getByRole('button', { name: 'Confirmar mis días' }).click();
  await scrolledDown(page);

  expectRelay(
    await framesWhile(
      page,
      { going: 'app-step-stack', coming: 'app-vote-thanks', words: 'h2' },
      async () => {
        await page.getByRole('button', { name: 'Confirmar mi voto' }).click();
      },
    ),
  );
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();
});

test('the event cancelled, its card takes the place of the management', async ({ page }) => {
  await page.route(`**/api/events/${participationId}`, (route) =>
    route.fulfill({
      json:
        route.request().method() === 'DELETE'
          ? { title: 'Cena de verano' }
          : {
              title: 'Cena de verano',
              timeZone: 'Europe/Madrid',
              deadline: '2026-07-01',
              state: 'open',
              options: [july6],
              confirmedOption: null,
              voters: 0,
              recommendedOptionIds: [],
              participationId,
              resultsId: 'r'.repeat(22),
              emails: [{ type: 'summary', status: 'sent', sentAt: '2026-06-15T10:00:00.000Z' }],
            },
    }),
  );
  await page.goto(`/manage/${participationId}#t=${'T'.repeat(22)}`);
  await page.locator('app-cancel-event button.cancel').click();
  await scrolledDown(page);

  expectRelay(
    await framesWhile(
      page,
      { going: 'app-manage-page article.card', coming: 'app-vote-ended', words: '> :first-child' },
      async () => {
        await page.getByRole('dialog').getByRole('button', { name: 'Cancelar evento' }).click();
      },
    ),
  );
  await expect(page.getByRole('heading', { name: 'Evento cancelado' })).toBeFocused();
});
