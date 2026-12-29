// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { expectSmooth, framesStepped, RECORDED_MS } from './card-frames.js';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const participationId = 'p'.repeat(22);
const july6 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null };
const managed = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [july6],
  confirmedOption: null,
  voters: 0,
  voterIdentity: 'named',
  organizerVote: null,
  recommendedOptionIds: [],
  participationId,
  resultsId: 'r'.repeat(22),
  emails: [{ type: 'summary', status: 'sent', sentAt: '2026-06-15T10:00:00.000Z' }],
};

interface Card {
  readonly top: number;
  readonly opacity: number;
}

interface Moment {
  readonly going: Card | null;
  readonly coming: Card | null;
  readonly words: number;
  readonly scroll: number;
}

/**
 * Every 10 ms of `going` giving way to `coming` after `act`, the page drawn every 50. The motions
 * are held still and placed: a busy computer draws too few frames in that time.
 */
async function relayed(
  page: Page,
  selectors: { readonly going: string; readonly coming: string; readonly words: string },
  act: () => Promise<void>,
): Promise<Moment[]> {
  // Watching before `act` starts: begun after it, it would wait for a change already made.
  const relay = await page.evaluateHandle(
    ({ going, coming, words }) => ({
      moments: new Promise<Moment[]>((resolve) => {
        const card = (selector: string): Card | null => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const top = element.getBoundingClientRect().top + window.scrollY;
          return { top, opacity: Number(getComputedStyle(element).opacity) };
        };
        const drawn = (): Promise<unknown> =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const motions = (): Animation[] =>
          document.querySelector('main.page')?.getAnimations({ subtree: true }) ?? [];
        const play = async (): Promise<void> => {
          const moments: Moment[] = [];
          for (let at = 0; at <= 500; at += 10) {
            for (const motion of motions()) {
              motion.playbackRate = 0;
              motion.currentTime = at;
            }
            if (at % 50 === 0) await drawn();
            moments.push({
              going: card(going),
              coming: card(coming),
              words: card(`${coming} ${words}`)?.opacity ?? NaN,
              scroll: window.scrollY,
            });
          }
          for (const motion of motions()) motion.playbackRate = 1;
          resolve(moments);
        };
        const started = new MutationObserver(() => {
          if (!document.querySelector(`${going}[inert]`)) return;
          started.disconnect();
          void play();
        });
        started.observe(document, { attributeFilter: ['inert'], subtree: true });
      }),
    }),
    selectors,
  );
  await act();
  return relay.evaluate(({ moments }) => moments);
}

async function expectRelay(
  page: Page,
  selectors: { readonly going: string; readonly coming: string; readonly words: string },
  act: () => Promise<void>,
): Promise<void> {
  const moments = await relayed(page, selectors, act);

  for (const [place, { going, coming, words }] of moments.entries()) {
    const at = `at ${String(place * 10)} ms`;
    const under = going?.opacity ?? NaN;
    const over = coming?.opacity ?? NaN;
    expect((1 - under) * (1 - over), `the page seen through the cards, ${at}`).toBeLessThan(0.1);
    const mixed = Math.min(under * (1 - over), over * words);
    expect(mixed, `the words of both cards at once, ${at}`).toBeLessThan(0.2);
    // The card may come from a little under its place.
    expect(Math.abs((coming?.top ?? NaN) - (going?.top ?? NaN)), at).toBeLessThanOrEqual(30.5);
  }
  const scrolls = moments.map(({ scroll }) => scroll);
  expect(scrolls[0]).toBeGreaterThan(0);
  expect(scrolls).toEqual(scrolls.toSorted((a, b) => b - a));
  expect(new Set(scrolls).size).toBeGreaterThan(5);
  expect(scrolls.at(-1)).toBe(0);
  await expect(page.locator(selectors.going)).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

async function scrolledDown(page: Page): Promise<void> {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
}

interface Drawn {
  readonly going: { readonly bottom: number; readonly held: number } | null;
  readonly coming: { readonly bottom: number } | null;
}

/**
 * The card that goes and the one that comes after `act` read as one card that changes: in every
 * frame where both are drawn they end at the same place, which glides from where the one that goes
 * ended to where the one that comes ends, and what the one that goes holds (`held`, in it) stays
 * where it was.
 */
async function expectOneCard(
  page: Page,
  cards: { readonly going: string; readonly coming: string; readonly held: string },
  act: () => Promise<void>,
): Promise<void> {
  const sample = await page.evaluateHandle(
    ({ going, coming, held }) =>
      (): Drawn => {
        const bottom = (element: Element): number =>
          element.getBoundingClientRect().bottom + window.scrollY;
        const left = document.querySelector(going);
        const came = document.querySelector(coming);
        const inside = left?.querySelector(held);
        return {
          going:
            left && inside
              ? { bottom: bottom(left), held: inside.getBoundingClientRect().top + window.scrollY }
              : null,
          coming: came && { bottom: bottom(came) },
        };
      },
    cards,
  );

  // The card that goes still, not rising from its own arrival.
  await expect(page.locator('.arriving')).toHaveCount(0);
  // Nor the card that comes, which the glide follows by itself (unit tests): its rise runs by the
  // browser's clock and the glide by the one this steps, a frame or two apart.
  await page.addStyleTag({
    content: '.arriving { translate: none !important } .entering { transform: none !important }',
  });

  const drawn = await framesStepped(page, sample, act, RECORDED_MS);

  const both = drawn.flatMap(({ going, coming }) => (going && coming ? [{ going, coming }] : []));
  expect(both.length).toBeGreaterThan(5);
  for (const [place, { going, coming }] of both.entries()) {
    expect(Math.abs(going.bottom - coming.bottom), `frame ${String(place)}`).toBeLessThan(1);
  }
  const held = drawn.flatMap(({ going }) => (going ? [going.held] : []));
  expect(Math.max(...held) - Math.min(...held)).toBeLessThan(1);
  const edge = drawn.flatMap(({ going, coming }) => {
    const card = going ?? coming;
    return card ? [card.bottom] : [];
  });
  expectSmooth(edge, (edge.at(-1) ?? NaN) - (edge[0] ?? NaN));
}

async function toLastStep(page: Page): Promise<void> {
  await page.route('**/api/events', (route) =>
    route.fulfill({ status: 201, json: { participationId, resultsId: 'r'.repeat(22) } }),
  );
  await page.goto('/new');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page)).toHaveAccessibleName('último paso');
  await expect(currentStep(page).getByText('ana@example.com', { exact: true })).toBeVisible();
  await stepsSettled(page);
}

async function toVoteSent(page: Page): Promise<void> {
  await page.route(`**/api/public/events/${participationId}`, (route) =>
    route.fulfill({
      json: {
        title: 'Cena de verano',
        organizerName: 'Ana',
        note: null,
        deadline: '2026-07-01',
        timeZone: 'Europe/Madrid',
        voterIdentity: 'named',
        state: 'open',
        options: [july6],
        confirmedOption: null,
      },
    }),
  );
  // Not an event of the account signed in, whose own vote would open instead.
  await page.route(`**/api/events/${participationId}`, (route) =>
    route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN', message: '' } } }),
  );
  await page.route(`**/api/public/events/${participationId}/participations`, (route) =>
    route.fulfill({ status: 201, json: { participationId: randomUUID() } }),
  );
  await page.goto(`/vote/${participationId}`);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await stepsSettled(page);
  await page.getByRole('button', { name: 'Confirmar mis días' }).click();
  await stepsSettled(page);
}

async function toOwnVoteSent(page: Page): Promise<void> {
  for (const [address, json] of [
    [`**/api/events/${participationId}`, managed],
    [`**/api/events/${participationId}/vote`, { ...managed, voters: 1 }],
  ] as const) {
    await page.route(address, (route) => route.fulfill({ json }));
  }
  await page.goto(`/manage/${participationId}/vote`);
  await page.getByRole('button', { name: 'Confirmar mis días' }).click();
  await stepsSettled(page);
}

async function toConsent(page: Page): Promise<void> {
  await page.route('**/api/auth/connecting-application', (route) =>
    route.fulfill({ json: { name: 'Claude', host: 'claude.example' } }),
  );
  await page.route('**/api/auth/oauth2/consent', (route) =>
    route.fulfill({ json: { redirect: true, url: 'cursor://mcp/callback?code=c0de' } }),
  );
  await page.goto('/connect?response_type=code&sig=abc');
  await expect(page.getByRole('heading', { name: 'Conectar Claude con qando' })).toBeFocused();
}

const steps = 'app-step-stack';
const stepCard = `${steps} .step.card`;
const done = 'app-create-done';
const consent = '.card:has(.can)';
const handed = '.card:not(:has(.can))';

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
  await toLastStep(page);
  await scrolledDown(page);

  await expectRelay(page, { going: steps, coming: done, words: 'h2' }, async () => {
    await currentStep(page).getByRole('button', { name: 'Crear', exact: true }).click();
  });
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();

  await scrolledDown(page);
  await expectRelay(page, { going: done, coming: stepCard, words: '.body' }, () =>
    page.getByRole('button', { name: 'Crear otro evento' }).click(),
  );
  await expect(currentStep(page).getByLabel('¿Qué organizamos?')).toHaveValue('');
});

test('the vote sent, the thanks take the place of the steps', async ({ page }) => {
  await toVoteSent(page);
  await scrolledDown(page);

  await expectRelay(page, { going: 'app-step-stack', coming: 'app-vote-thanks', words: 'h2' }, () =>
    page.getByRole('button', { name: 'Confirmar mi voto' }).click(),
  );
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();
});

test('the organizer’s vote sent, their thanks take the place of the steps', async ({ page }) => {
  await toOwnVoteSent(page);
  await scrolledDown(page);

  await expectRelay(page, { going: steps, coming: 'app-organizer-thanks', words: 'h1' }, () =>
    page.getByRole('button', { name: 'Confirmar mi voto' }).click(),
  );
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();
});

test.describe('the event cancelled', () => {
  const cancelled = { status: 200, json: { title: 'Cena de verano' } };
  const refused = { status: 403, json: { error: { code: 'FORBIDDEN', message: '' } } };
  let answered: Promise<typeof cancelled | typeof refused>;

  test.beforeEach(async ({ page }) => {
    answered = Promise.resolve(cancelled);
    await page.route(`**/api/events/${participationId}`, async (route) => {
      const cancelling = route.request().method() === 'DELETE';
      await route.fulfill(cancelling ? await answered : { json: managed });
    });
    await page.goto(`/manage/${participationId}#t=${'T'.repeat(22)}`);
    await page.locator('app-cancel-event button.cancel').click();
  });

  async function confirm(page: Page): Promise<void> {
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar evento' }).click();
  }

  test('its card takes the place of the management', async ({ page }) => {
    await scrolledDown(page);

    await expectRelay(
      page,
      {
        going: 'app-manage-page article.card',
        coming: 'app-vote-ended',
        words: '> :first-child',
      },
      () => confirm(page),
    );
    await expect(page.getByRole('heading', { name: 'Evento cancelado' })).toBeFocused();
  });

  test('its card and the management glide as one card', async ({ page }) => {
    await expectOneCard(
      page,
      { going: 'app-manage-page article.card', coming: 'app-vote-ended', held: 'h1' },
      () => confirm(page),
    );
  });

  for (const [answer, heading] of [
    [cancelled, 'Evento cancelado'],
    [refused, 'No tienes acceso a este evento'],
  ] as const) {
    test(`"${heading}" takes the focus from a question asked meanwhile`, async ({ page }) => {
      let give = (): void => undefined;
      answered = new Promise((resolve) => {
        give = () => {
          resolve(answer);
        };
      });
      await confirm(page);
      await page.getByRole('button', { name: 'Plazo de votación' }).click();
      // By the keys: a click while the section unfolds may land on what moves under the pointer.
      await page.getByRole('button', { name: 'Cerrar votación' }).press('Enter');
      // By its name: the question answered may still be fading out.
      await expect(
        page.getByRole('dialog', { name: '¿Cerrar la votación de "Cena de verano"?' }),
      ).toBeVisible();

      give();

      await expect(page.getByRole('heading', { name: heading })).toBeFocused();
    });
  }
});

test('an assistant allowed, the card that says to go back to it takes the place of the consent', async ({
  page,
}) => {
  await toConsent(page);
  await scrolledDown(page);

  await expectRelay(page, { going: consent, coming: handed, words: 'h1' }, () =>
    page.getByRole('button', { name: 'Permitir' }).click(),
  );
  await expect(page.getByRole('heading', { name: 'Vuelve a Claude' })).toBeFocused();
});

test.describe('as one card, from the top of the page', () => {
  test('the wizard and "¡Hecho!", either way', async ({ page }) => {
    await toLastStep(page);

    await expectOneCard(page, { going: stepCard, coming: done, held: '.who-name' }, () =>
      currentStep(page).getByRole('button', { name: 'Crear', exact: true }).click(),
    );
    await expect(page.locator(steps)).toHaveCount(0);

    await expectOneCard(page, { going: done, coming: stepCard, held: 'h2' }, () =>
      page.getByRole('button', { name: 'Crear otro evento' }).click(),
    );
  });

  test('the vote and the thanks', async ({ page }) => {
    await toVoteSent(page);

    await expectOneCard(page, { going: stepCard, coming: 'app-vote-thanks', held: '.bubble' }, () =>
      page.getByRole('button', { name: 'Confirmar mi voto' }).click(),
    );
  });

  test('the organizer’s vote and the thanks', async ({ page }) => {
    await toOwnVoteSent(page);

    await expectOneCard(
      page,
      { going: stepCard, coming: 'app-organizer-thanks', held: '.bubble' },
      () => page.getByRole('button', { name: 'Confirmar mi voto' }).click(),
    );
  });

  test('the consent and the card after it', async ({ page }) => {
    await toConsent(page);

    await expectOneCard(page, { going: consent, coming: handed, held: 'h1' }, () =>
      page.getByRole('button', { name: 'Permitir' }).click(),
    );
  });
});
