// The voting page of an event that asks its voters for an email. The API is answered here, so
// nothing is stored or sent.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { expectSmooth, framesWhile, nextFrames } from './card-frames.js';
import { expectEveryStopShowsFocus } from './focus.js';

const participationId = 'p'.repeat(22);
const eventApi = `**/api/public/events/${participationId}`;
const july6 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null };
const EVAS = { name: 'Eva', votes: { [july6.id]: 'unavailable' } };
const ANA = { name: 'Ana', email: 'ana@example.com' };

const QUICK = 'Me adapto a lo que elija la mayoría…';
const CHOOSE = 'Quiero elegir mis preferencias…';

interface Known {
  readonly account?: typeof ANA;
  /** The vote this browser holds. */
  readonly kept?: typeof EVAS;
  /** The vote the account shows as the page opens. */
  readonly voted?: typeof EVAS;
  /** The vote the email has as it is confirmed. */
  readonly found?: typeof EVAS;
}

async function open(page: Page, { account, kept, voted, found }: Known = {}): Promise<void> {
  if (kept) {
    await page.addInitScript(
      ([key, token]) => {
        localStorage.setItem(key, token);
      },
      [`qando.voteToken.${participationId}`, 'v'.repeat(22)] as const,
    );
  }
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: account ?? null }));
  await page.route('**/api/auth/sign-out', (route) => route.fulfill({ json: { signedOut: true } }));
  await page.route(`${eventApi}/account-vote`, (route) =>
    route.fulfill({ json: { email: account?.email, vote: voted ?? null } }),
  );
  await page.route(eventApi, (route) =>
    route.fulfill({
      json: {
        title: 'Cena de verano',
        organizerName: 'Pietro',
        note: null,
        deadline: '2026-07-01',
        timeZone: 'Europe/Madrid',
        voterIdentity: 'verified',
        state: 'open',
        options: [july6],
        confirmedOption: null,
      },
    }),
  );
  await page.route(`${eventApi}/voter-code`, (route) =>
    route.fulfill({ json: { sent: true, resendAfterSeconds: 30 } }),
  );
  await page.route(`${eventApi}/voter-email`, (route) =>
    route.fulfill({ json: { vote: found ?? null } }),
  );
  await page.route(`${eventApi}/participations`, (route) =>
    route.fulfill({ status: 201, json: { participationId: randomUUID() } }),
  );
  await page.route(`${eventApi}/participations/mine`, (route) =>
    route.fulfill({ json: kept ?? EVAS }),
  );
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto(`/vote/${participationId}`);
  await expect(page.getByRole('button', { name: CHOOSE })).toBeVisible();
}

const nameField = (page: Page) => page.getByLabel('Escribe tu nombre para votar');
const emailField = (page: Page) => page.getByLabel('Escribe tu email', { exact: true });
const codeField = (page: Page) => page.getByLabel('Código', { exact: true });

async function fill(page: Page, email = 'eva@example.com'): Promise<void> {
  await nameField(page).fill('Eva');
  await emailField(page).fill(email);
}

async function askCode(page: Page, way: string): Promise<void> {
  await fill(page);
  await page.getByRole('button', { name: way }).click();
  await expect(codeField(page)).toBeFocused();
}

test('a vote is cast with its email by the keyboard alone, every stop showing its focus', async ({
  page,
}) => {
  await open(page);
  await fill(page);
  expect(await expectEveryStopShowsFocus(page)).toEqual(
    expect.arrayContaining([QUICK, CHOOSE, 'Privacidad y condiciones']),
  );

  await page.getByRole('button', { name: QUICK }).press('Enter');
  await expect(codeField(page)).toBeFocused();
  expect(await expectEveryStopShowsFocus(page)).toEqual(expect.arrayContaining(['Cambiar email']));

  await codeField(page).focus();
  await page.keyboard.type('482915');
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();
});

test('whoever is signed in ends the session by the keyboard, to the first empty field', async ({
  page,
}) => {
  await open(page, { account: ANA, voted: EVAS });
  expect(await expectEveryStopShowsFocus(page)).toEqual(
    expect.arrayContaining(['Cerrar sesión', QUICK, CHOOSE]),
  );

  await currentStep(page).getByRole('button', { name: 'Cerrar sesión' }).press('Enter');
  await expect(nameField(page)).toBeFocused();
  await expect(nameField(page)).toHaveValue('');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Entrar' })).toBeVisible();
});

/** From the calendar, where the account signed in has gone. */
async function signOutFromMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: CHOOSE }).press('Enter');
  await expect(page.getByRole('region', { name: 'paso 2' })).toBeFocused();
  await page.getByRole('button', { name: 'Cuenta de Ana' }).press('Enter');
  await page.locator('#account-menu').getByRole('button', { name: 'Cerrar sesión' }).press('Enter');
  await expect(page.getByRole('region', { name: 'paso 1' })).toBeVisible();
}

test('the account menu ends the session from the calendar by the keyboard, to the name to give', async ({
  page,
}) => {
  await open(page, { account: ANA });

  await signOutFromMenu(page);

  await expect(nameField(page)).toBeFocused();
  await expect(emailField(page)).toHaveValue('');
  expect(await expectEveryStopShowsFocus(page)).toEqual(
    expect.arrayContaining(['Entrar', 'Escribe tu nombre para votar', 'Escribe tu email']),
  );
});

for (const [what, known, status] of [
  ['the account’s email has a vote', { account: ANA, found: EVAS }, 200],
  ['the account’s email cannot be confirmed', { account: ANA }, 500],
] as const) {
  test(`the focus stays on the choice pressed when ${what}`, async ({ page }) => {
    await open(page, known);
    if (status !== 200) {
      await page.route(`${eventApi}/voter-email`, (route) => route.fulfill({ status, json: {} }));
    }
    const choice = page.getByRole('button', { name: CHOOSE });

    await choice.press('Enter');

    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(choice).toBeFocused();
  });
}

test('the focus goes to step 1 when the choice pressed is off, its email to be typed again', async ({
  page,
}) => {
  await open(page, { kept: EVAS });
  for (const path of ['participations', 'participations/mine']) {
    await page.route(`${eventApi}/${path}`, (route) =>
      route.fulfill({
        status: 403,
        json: {
          error: {
            code: path === 'participations' ? 'EMAIL_NOT_CONFIRMED' : 'FORBIDDEN',
            message: 'No.',
            details: [],
          },
        },
      }),
    );
  }

  await page.getByRole('button', { name: QUICK }).press('Enter');

  await expect(page.getByText('Tu voto no se ha enviado.')).toBeVisible();
  await expect(currentStep(page)).toBeFocused();
});

test('the example in the email’s field is lighter than what is typed in it', async ({ page }) => {
  await open(page);

  const [example, typed] = await emailField(page).evaluate((field) => [
    getComputedStyle(field, '::placeholder').fontWeight,
    getComputedStyle(field).fontWeight,
  ]);

  expect([example, typed]).toEqual(['400', '600']);
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  /** Once nothing in the step glides, unfolds or fades. */
  async function still(page: Page): Promise<void> {
    // A glide starts only with the render after the change that makes it.
    await nextFrames(page);
    await expect(currentStep(page).locator('[style*="height"], [style*="opacity"]')).toHaveCount(0);
  }

  function cards(frames: readonly { readonly card: number }[]): number[] {
    return frames.map(({ card }) => card);
  }

  test('step 1 glides to the code and back to the email, each fading into the other', async ({
    page,
  }) => {
    await open(page);
    await fill(page);
    await still(page);
    // By their elements: what goes is out of the accessibility tree at once.
    const welcome = currentStep(page).locator('app-vote-welcome');
    const code = currentStep(page).locator('app-code-step');

    const toCode = await framesWhile(page, '.content', async () => {
      await page.getByRole('button', { name: QUICK }).click();
      await expect(code).toHaveCount(1);
      await expect(welcome).toHaveCount(1);
    });
    expectSmooth(cards(toCode), -60);
    await still(page);
    await expect(welcome).toHaveCount(0);

    const back = await framesWhile(page, '.content', async () => {
      await page.getByRole('button', { name: 'Cambiar email', exact: true }).click();
      await expect(welcome).toHaveCount(1);
      await expect(code).toHaveCount(1);
    });
    expectSmooth(cards(back), 60);
    await still(page);
    await expect(code).toHaveCount(0);
    await expect(emailField(page)).toBeFocused();
  });

  test('the code glides to step 1 with the vote its email has', async ({ page }) => {
    await open(page, { found: EVAS });
    await askCode(page, QUICK);
    await still(page);

    const frames = await framesWhile(page, '.content', async () => {
      await codeField(page).fill('482915');
      await expect(page.getByText('Ya has votado con este email.')).toHaveCount(1);
    });
    expectSmooth(cards(frames), 60);
    await still(page);
    await expect(nameField(page)).toHaveValue('Eva');
  });

  test('the code stays in step 1 while the calendar takes its place', async ({ page }) => {
    await open(page);
    await askCode(page, CHOOSE);
    await still(page);
    const seen = await page.evaluateHandle(() => {
      const names = new Set<string>();
      new MutationObserver((changes) => {
        for (const { addedNodes } of changes) {
          for (const node of addedNodes) names.add(node.nodeName.toLowerCase());
        }
      }).observe(document.body, { childList: true, subtree: true });
      return names;
    });

    await codeField(page).fill('482915');
    await expect(page.getByRole('region', { name: 'paso 2' })).toBeVisible();
    await stepsSettled(page);

    const added = await seen.evaluate((names) => [...names]);
    expect(added).toContain('app-vote-days');
    expect(added).not.toContain('app-vote-welcome');
  });

  test('the email refused is said at once in the room its hint keeps, the card as tall as before', async ({
    page,
  }) => {
    await open(page);
    await fill(page, 'eva@');
    await still(page);
    const refused = page.getByRole('alert').filter({ hasText: 'Revisa el email' });

    const said = await framesWhile(page, '.choices', async () => {
      await page.getByRole('button', { name: QUICK }).click();
      await expect(refused).toBeVisible();
    });

    expectSmooth(cards(said), 0);
    expectSmooth(
      said.map(({ under }) => under),
      0,
    );
  });

  test('step 1 comes back whole, the cursor in its name, as the account menu ends the session', async ({
    page,
  }) => {
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 375, height: 560 });
    await open(page, { account: ANA });
    await still(page);

    await signOutFromMenu(page);
    await stepsSettled(page);

    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toBeInViewport({ ratio: 1 });
    const scrolledInside = await currentStep(page).evaluate(
      (card) =>
        [card, ...card.querySelectorAll('*')].filter(({ scrollTop }) => scrollTop !== 0).length,
    );
    expect(scrolledInside).toBe(0);
  });

  function expectOneWay(frames: Awaited<ReturnType<typeof framesWhile>>): void {
    expectSmooth(
      frames.map(({ under }) => under),
      0,
    );
  }

  for (const [what, known, button] of [
    ['the account’s email', { account: ANA }, 'Cerrar sesión'],
    ['the vote the account has', { account: ANA, voted: EVAS }, 'Cerrar sesión'],
    ['the vote this browser holds', { kept: EVAS }, 'Votar con otro email'],
  ] as const) {
    test(`step 1 goes one way from ${what} to the field of another email`, async ({ page }) => {
      await open(page, known);
      await still(page);

      const frames = await framesWhile(page, '.choices', async () => {
        await page.getByRole('button', { name: button, exact: true }).click();
        await expect(page.locator('#voter-email')).toHaveCount(1);
      });

      expectOneWay(frames);
      await still(page);
      await expect(emailField(page)).toHaveValue('');
    });
  }

  test('step 1 goes one way to the vote that the account’s email has, and from it to the field', async ({
    page,
  }) => {
    await open(page, { account: ANA, found: EVAS });
    await still(page);
    const notice = page.getByText('Ya has votado con este email.');

    const found = await framesWhile(page, '.choices', async () => {
      await page.getByRole('button', { name: QUICK }).click();
      await expect(notice).toHaveCount(1);
    });
    expectOneWay(found);
    await still(page);

    const asked = await framesWhile(page, '.choices', async () => {
      await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
      await expect(page.locator('#voter-email')).toHaveCount(1);
    });
    expectOneWay(asked);
    await still(page);
    await expect(notice).toHaveCount(0);
  });
});
