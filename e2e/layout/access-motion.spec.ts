// The API is answered here, so no email is sent, no session is opened and no assistant connected.
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  expectGlides,
  expectSmooth,
  framesStepped,
  heldHeights,
  linesUnderCode,
  recordWhile,
} from './card-frames.js';

// With motion: it watches the cards as they grow and shrink.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const ANA = { name: 'Ana', email: 'ana@example.com' };

function errorOf(code: string): object {
  return { error: { code, message: 'x', details: [] } };
}

async function openSignIn(page: Page, refusal = 'CODE_EXPIRED'): Promise<void> {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.route('**/api/auth/sign-in-code', (route) =>
    route.fulfill({ json: { sent: true, resendAfterSeconds: 30 } }),
  );
  await page.route('**/api/auth/sign-in', (route) =>
    route.fulfill({ status: 400, json: errorOf(refusal) }),
  );
  // A clock that runs: the motion counts its time by it.
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await still(page);
}

/** Once nothing in `within` glides, unfolds or fades. */
async function still(page: Page, within: Locator = page.locator('main')): Promise<void> {
  await expect(within.locator('[style*="height"], [style*="opacity"]')).toHaveCount(0);
}

function card(page: Page) {
  return page.locator('main section.card');
}

test('the email gives way to the code, the card gliding to its height, and back', async ({
  page,
}) => {
  await openSignIn(page);
  await page.getByLabel('Tu email').fill(ANA.email);

  const toCode = await heldHeights(page, card(page), async () => {
    await page.getByRole('button', { name: 'Enviar código' }).click();
    await expect(page.getByRole('heading', { name: 'Escribe el código' })).toBeVisible();
  });
  expectSmooth(toCode, 0);
  await still(page);

  const back = await heldHeights(page, card(page), async () => {
    await page.getByRole('button', { name: 'Cambiar email' }).click();
  });
  expectSmooth(back, 0);
  expect(Math.abs((back.at(-1) ?? NaN) - (toCode[0] ?? NaN))).toBeLessThan(1);
});

test('what is said of an email that is not one unfolds, the card growing with it', async ({
  page,
}) => {
  await openSignIn(page);
  await page.getByLabel('Tu email').fill('ana@');

  const heights = await heldHeights(page, card(page), async () => {
    await page.getByRole('button', { name: 'Enviar código' }).click();
  });

  expectSmooth(heights, 15);
});

test('a code that no longer works unfolds "Enviar código nuevo", the card growing with it', async ({
  page,
}) => {
  await openSignIn(page);
  await page.getByLabel('Tu email').fill(ANA.email);
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByLabel('Código')).toBeFocused();
  await still(page);

  const heights = await heldHeights(page, card(page), async () => {
    await page.getByLabel('Código').fill('482915');
    await expect(page.getByRole('button', { name: /^Enviar código nuevo/ })).toBeAttached();
  });

  // "Reenviar código" folds as the button unfolds, slow where the button is fast: the card goes a
  // little past its height and back.
  expectGlides(heights);
  expect((heights.at(-1) ?? NaN) - (heights[0] ?? NaN)).toBeGreaterThan(30);
});

test('the line under the code changes by cut, the card not moving by a pixel', async ({ page }) => {
  await openSignIn(page);
  let answer = (): void => undefined;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/api/auth/sign-in', async (route) => {
    await answered;
    await route.fulfill({
      status: 400,
      json: { error: { code: 'WRONG_CODE', message: 'x', details: [], attemptsLeft: 4 } },
    });
  });
  await page.getByLabel('Tu email').fill(ANA.email);
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByLabel('Código')).toBeFocused();
  await still(page);

  const checking = await heldHeights(page, card(page), async () => {
    await page.getByLabel('Código').fill('482915');
    await expect(page.getByRole('status').filter({ hasText: 'Comprobando' })).toBeVisible();
  });
  const refused = await heldHeights(page, card(page), async () => {
    answer();
    await expect(page.getByText('Código incorrecto. Te quedan 4 intentos.')).toBeVisible();
  });

  for (const heights of [checking, refused]) {
    const all = JSON.stringify(heights.map((height) => Math.round(height * 10) / 10));
    expect(Math.max(...heights) - Math.min(...heights), all).toBeLessThan(0.5);
  }
  expect(Math.abs((refused[0] ?? NaN) - (checking[0] ?? NaN))).toBeLessThan(0.5);
});

test('the lines under the code follow its line as a check that failed takes its place, frame by frame', async ({
  page,
}) => {
  await openSignIn(page);
  let answer = (): void => undefined;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/api/auth/sign-in', async (route) => {
    await answered;
    await route.fulfill({ status: 500, json: errorOf('INTERNAL') });
  });
  await page.getByLabel('Tu email').fill(ANA.email);
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await page.getByLabel('Código').fill('482915');
  await expect(page.getByRole('status').filter({ hasText: 'Comprobando' })).toBeVisible();
  await still(page);

  const tops = await framesStepped(
    page,
    await linesUnderCode(card(page)),
    async () => {
      answer();
      await expect(page.getByText('No se ha podido comprobar el código.')).toBeVisible();
    },
    600,
  );

  expectGlides(tops);
});

async function openDeletion(
  page: Page,
  deletionCode: Parameters<Page['route']>[1],
): Promise<Locator> {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: ANA }));
  await page.route('**/api/me/deletion-code', deletionCode);
  // Never answered: the check goes on.
  await page.route('**/api/me/deletion', () => undefined);
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/new');
  await page
    .getByRole('banner')
    .getByRole('button', { name: /^Cuenta de / })
    .click();
  const menu = page.locator('#account-menu');
  await menu.getByText(ANA.email, { exact: true }).hover();
  await menu.getByRole('button', { name: 'Eliminar mi cuenta', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '¿Eliminar tu cuenta?' })).toBeVisible();
  await still(page, dialog);
  // Its card comes in growing a little.
  await expect
    .poll(() => dialog.locator('.card').evaluate((card) => card.getAnimations().length))
    .toBe(0);
  return dialog;
}

const SENT = { json: { sent: true, resendAfterSeconds: 30 } };

test("the account deletion's question gives way to its code, the dialog gliding to its height", async ({
  page,
}) => {
  const dialog = await openDeletion(page, (route) => route.fulfill(SENT));

  const heights = await heldHeights(page, dialog.locator('.card'), async () => {
    await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
    await expect(dialog.getByLabel('Código', { exact: true })).toBeAttached();
  });

  expectSmooth(heights, 0);
});

interface AnswersFrame {
  readonly gaps: number[];
  /** From the lowest row's bottom to where the box gliding cuts what it holds. */
  readonly shadowRoom: number;
}

async function answersWhile(dialog: Locator, act: () => Promise<void>): Promise<AnswersFrame[]> {
  const sample = await dialog.locator('.card').evaluateHandle((element) => (): AnswersFrame => {
    const { bottom } = element.getBoundingClientRect();
    const steps = element.querySelector('.steps');
    const answers = [...element.querySelectorAll('.answers')];
    const clipBottom =
      (steps?.getBoundingClientRect().bottom ?? NaN) +
      (parseFloat(steps ? getComputedStyle(steps).getPropertyValue('--glide-overhang') : '') || 0);
    return {
      gaps: answers.map((row) => bottom - row.getBoundingClientRect().bottom),
      shadowRoom:
        clipBottom - Math.max(...answers.map((row) => row.getBoundingClientRect().bottom)),
    };
  });
  return recordWhile(sample, act, 1500);
}

function expectAnswersAtEdge(frames: readonly AnswersFrame[], gap: number): void {
  const all = JSON.stringify(frames.map(({ gaps }) => gaps.map(Math.round)));
  const crossing = frames.filter(({ gaps }) => gaps.length === 2);
  expect(crossing.length, all).toBeGreaterThan(0);
  for (const { gaps } of crossing) {
    for (const each of gaps) expect(Math.abs(each - gap), all).toBeLessThan(1);
  }
  // The reach of a raised button's shadow under it.
  for (const { shadowRoom } of frames) expect(shadowRoom).toBeGreaterThanOrEqual(22);
}

test("the account deletion's answers travel with the dialog's bottom edge as it glides, their shadows whole", async ({
  page,
}) => {
  const dialog = await openDeletion(page, (route) => route.fulfill(SENT));

  const frames = await answersWhile(dialog, async () => {
    await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
  });

  const atRest = frames[0]?.gaps[0] ?? NaN;
  expectAnswersAtEdge(frames, atRest);
  for (const { gaps } of frames) {
    for (const gap of gaps) expect(Math.abs(gap - atRest)).toBeLessThan(1);
  }
});

test("the account deletion's answers that leave glide down to its bottom edge as what failed folds on, those that come at the edge", async ({
  page,
}) => {
  let asked = 0;
  let holds = true;
  let answer = (): void => undefined;
  const dialog = await openDeletion(page, (route) => {
    asked += 1;
    if (asked === 1) return route.fulfill({ status: 500, json: errorOf('INTERNAL') });
    if (!holds) return route.fulfill(SENT);
    holds = false;
    answer = () => void route.fulfill(SENT);
    return Promise.resolve();
  });
  const send = dialog.getByRole('button', { name: 'Enviar código', exact: true });
  await send.click();
  await expect(dialog.getByText('No se ha podido enviar el código.')).toBeVisible();
  await still(page, dialog);
  const noticeHeight = (): Promise<number> =>
    dialog.evaluate(async (element) => {
      // Once the motion has drawn the clock's time.
      await new Promise(requestAnimationFrame);
      return element.querySelector('app-failure-notice')?.getBoundingClientRect().height ?? 0;
    });
  const unfolded = await noticeHeight();

  // The clock, the motion's time, held from the click and moved on only here until the code step is
  // on the page: the fold cannot end before the answer comes, however slow the browser.
  let now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now);
  const frames = await answersWhile(dialog, async () => {
    await send.click();
    // Answered at once, the brief fade would end before a fold that starts slow had moved the
    // answers a pixel on a wide screen.
    while ((await noticeHeight()) >= unfolded * 0.75) {
      // Two frames a step: few enough calls for the recording's time, too few pixels for a jump.
      now += 32;
      await page.clock.setFixedTime(now);
    }
    answer();
    await expect(dialog.getByLabel('Código', { exact: true })).toBeAttached();
    await page.clock.setSystemTime(now);
  });
  const atRest = frames.at(-1)?.gaps[0] ?? NaN;
  const all = JSON.stringify(frames.map(({ gaps }) => gaps.map(Math.round)));
  const crossing = frames.filter(({ gaps }) => gaps.length === 2);
  expect(crossing.length, all).toBeGreaterThan(0);
  for (const { gaps } of crossing)
    expect(Math.abs(Math.min(...gaps) - atRest), all).toBeLessThan(1);
  // The highest row: the one that leaves, while both are on the page; it goes once faded out.
  const leaving = frames
    .slice(0, frames.findLastIndex(({ gaps }) => gaps.length === 2) + 1)
    .map(({ gaps }) => Math.max(...gaps));
  const way = (leaving[0] ?? NaN) - atRest;
  expect(way, all).toBeGreaterThan(30);
  const left = leaving[frames.findIndex(({ gaps }) => gaps.length === 2)] ?? NaN;
  expect(left - (leaving.at(-1) ?? NaN), all).toBeGreaterThan(1);
  for (const [place, gap] of leaving.entries()) {
    const before = leaving[place - 1] ?? gap;
    expect(gap - before, all).toBeLessThan(1);
    expect(before - gap, all).toBeLessThan(way / 2);
  }
  for (const { shadowRoom } of frames) expect(shadowRoom).toBeGreaterThanOrEqual(22);

  await page.getByRole('button', { name: 'Volver', exact: true }).click();
  await page
    .getByRole('banner')
    .getByRole('button', { name: /^Cuenta de / })
    .click();
  await page.locator('#account-menu').getByText(ANA.email, { exact: true }).hover();
  await page.getByRole('button', { name: 'Eliminar mi cuenta', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: '¿Eliminar tu cuenta?' })).toBeVisible();
  asked = 0;
  await send.click();
  await expect(dialog.getByText('No se ha podido enviar el código.')).toBeVisible();
  await still(page, dialog);
  await expect
    .poll(() => dialog.locator('.card').evaluate((card) => card.getAnimations().length))
    .toBe(0);
  // Held, the notice has not started folding as the code comes: the card has not moved yet.
  const heights = await heldHeights(page, dialog.locator('.card'), async () => {
    await send.click();
    await expect(dialog.getByLabel('Código', { exact: true })).toBeAttached();
  });
  expectGlides(heights);
});

test("what is said of an account deletion's code not sent unfolds with its room, and folds with it", async ({
  page,
}) => {
  let asked = 0;
  const dialog = await openDeletion(page, async (route) => {
    asked += 1;
    // The second is never answered: what was said folds as it is asked.
    if (asked === 1) await route.fulfill({ status: 500, json: errorOf('INTERNAL') });
  });
  const card = dialog.locator('.card');
  const send = dialog.getByRole('button', { name: 'Enviar código', exact: true });

  const failed = await heldHeights(page, card, async () => {
    await send.click();
    await expect(dialog.getByText('No se ha podido enviar el código.')).toBeAttached();
  });
  expectSmooth(failed, 30);
  await still(page, dialog);

  const again = await heldHeights(page, card, async () => {
    await send.click();
  });
  expectSmooth(again, -30);
  expect(Math.abs((again.at(-1) ?? NaN) - (failed[0] ?? NaN))).toBeLessThan(1);
});

test("the account deletion's hint gives way to its check by cut, the dialog not moving by a pixel", async ({
  page,
}, testInfo) => {
  const dialog = await openDeletion(page, (route) => route.fulfill(SENT));
  await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(dialog.getByLabel('Código', { exact: true })).toBeFocused();
  await still(page, dialog);

  const checking = await heldHeights(page, dialog.locator('.card'), async () => {
    await dialog.getByLabel('Código', { exact: true }).fill('482915');
    await expect(dialog.locator('.checking')).toBeVisible();
  });
  if (testInfo.project.name === 'layout phone') {
    // There the hint takes two lines: the dialog glides to the check's one.
    expectGlides(checking);
  } else {
    const all = JSON.stringify(checking.map((height) => Math.round(height * 10) / 10));
    expect(Math.max(...checking) - Math.min(...checking), all).toBeLessThan(0.5);
  }
});

test("the lines under the account deletion's code follow its hint as the check takes its place, frame by frame", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'only there the hint takes two lines');
  const dialog = await openDeletion(page, (route) => route.fulfill(SENT));
  await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await expect(dialog.getByLabel('Código', { exact: true })).toBeFocused();
  await still(page, dialog);

  const tops = await framesStepped(
    page,
    await linesUnderCode(dialog),
    async () => {
      await dialog.getByLabel('Código', { exact: true }).fill('482915');
      await expect(dialog.locator('.checking')).toBeVisible();
    },
    600,
  );

  expectGlides(tops);
});

/**
 * No frame further than `most` from the one before: a fold ends at its fastest, a few px a frame.
 */
function expectNoJump(heights: readonly number[], most: number): void {
  const all = JSON.stringify(heights.map((height) => Math.round(height)));
  for (const [place, height] of heights.entries())
    expect(Math.abs(height - (heights[place - 1] ?? height)), all).toBeLessThan(most);
}

test("what is said of a code not sent again in the account deletion's code step unfolds with its room, and folds with it", async ({
  page,
}) => {
  let asked = 0;
  const dialog = await openDeletion(page, (route) => {
    asked += 1;
    return asked === 2
      ? route.fulfill({ status: 500, json: errorOf('INTERNAL') })
      : route.fulfill({ json: { sent: true, resendAfterSeconds: 1 } });
  });
  await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
  const resend = dialog.getByRole('button', { name: 'Reenviar código', exact: true });
  await expect(resend).toBeEnabled();
  await still(page, dialog);
  const card = dialog.locator('.card');

  const failed = await heldHeights(page, card, async () => {
    await resend.click();
    await expect(dialog.getByText('No hemos podido enviarte el código.')).toBeAttached();
  });
  expectSmooth(failed, 30);
  await still(page, dialog);

  const height = await card.evaluateHandle(
    (element) => () => element.getBoundingClientRect().height,
  );
  const again = await framesStepped(page, height, () => resend.click(), 600);
  expectNoJump(again, 12);
  expect(Math.abs((again.at(-1) ?? NaN) - (failed[0] ?? NaN))).toBeLessThan(1);
});

test('what is said of a check held back in the account deletion folds with its room as the wait ends', async ({
  page,
}) => {
  const dialog = await openDeletion(page, (route) => route.fulfill(SENT));
  await page.route('**/api/me/deletion', (route) =>
    route.fulfill({
      status: 429,
      headers: { 'Retry-After': '4' },
      json: { error: { code: 'RATE_LIMITED', message: 'Too many requests', details: [] } },
    }),
  );
  await dialog.getByRole('button', { name: 'Enviar código', exact: true }).click();
  await dialog.getByLabel('Código', { exact: true }).fill('482915');
  const notice = dialog.locator('.line app-failure-notice');
  await expect(notice).toContainText('Podrás probar de nuevo');
  await still(page, dialog);
  const sample = await dialog.evaluateHandle((element) => {
    const card = element.querySelector('.card');
    if (!card) throw new Error('No card');
    return () => ({
      height: card.getBoundingClientRect().height,
      said: element.querySelector('.line app-failure-notice')?.textContent ?? '',
    });
  });

  // The wait reads the clock once a second: set past its end, it ends within a second, and its
  // notice folds while the clock is moved on.
  const frames = await framesStepped(
    page,
    sample,
    async () => {
      await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 5000);
    },
    1600,
  );
  // Recorded only once the wait had ended, the frames would hold no fold, and pass.
  expect(frames[0]?.said).toContain('Podrás probar de nuevo');
  expect(frames.at(-1)?.said).toBe('');
  expect((frames[0]?.height ?? NaN) - (frames.at(-1)?.height ?? NaN)).toBeGreaterThan(10);
  expectNoJump(
    frames.map(({ height }) => height),
    12,
  );
});

interface Application {
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly connectedAt: string;
}

const claude: Application = {
  id: 'c1',
  name: 'Claude',
  host: 'claude.ai',
  connectedAt: '2026-11-24T12:00:00.000Z',
};
const chatgpt: Application = {
  id: 'c2',
  name: 'ChatGPT',
  host: 'chatgpt.com',
  connectedAt: '2026-11-20T12:00:00.000Z',
};

async function openConnectedApps(page: Page, listed: readonly Application[]): Promise<void> {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: ANA }));
  await page.route('**/api/me/connected-apps', (route) => route.fulfill({ json: listed }));
  await page.route('**/api/me/connected-apps/*', (route) =>
    route.fulfill({ json: { disconnected: true } }),
  );
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/connected-apps');
  await expect(page.getByRole('heading', { name: 'Apps conectadas' })).toBeVisible();
  await still(page);
}

async function askToDisconnect(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `Desconectar ${name}` }).click();
  await still(page);
}

test('a disconnected application folds its row away, the card shrinking with it', async ({
  page,
}) => {
  await openConnectedApps(page, [claude, chatgpt]);
  await askToDisconnect(page, 'Claude');

  const heights = await heldHeights(page, card(page), async () => {
    await page.getByRole('button', { name: 'Sí' }).click();
  });

  expectSmooth(heights, -40);
  await expect(page.getByRole('heading', { name: 'Apps conectadas' })).toBeFocused();
});

test('the last application disconnected gives way to what is said of none, the card gliding', async ({
  page,
}) => {
  await openConnectedApps(page, [claude]);
  await askToDisconnect(page, 'Claude');

  const heights = await heldHeights(page, card(page), async () => {
    await page.getByRole('button', { name: 'Sí' }).click();
    await expect(page.getByText('No tienes ninguna aplicación conectada.')).toBeVisible();
  });

  expectSmooth(heights, 0);
});

test("the consent's notice that the answer could not be sent unfolds, the card growing with it", async ({
  page,
}) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: ANA }));
  await page.route('**/api/auth/connecting-application', (route) =>
    route.fulfill({ json: { name: 'Claude', host: 'claude.ai' } }),
  );
  await page.route('**/api/auth/oauth2/consent', (route) =>
    route.fulfill({ status: 500, json: errorOf('INTERNAL_ERROR') }),
  );
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto(
    '/connect?response_type=code&client_id=https%3A%2F%2Fclaude.example%2Fmcp.json&sig=abc',
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await still(page);

  const heights = await heldHeights(page, card(page), async () => {
    await page.getByRole('button', { name: 'Permitir' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
  });

  expectSmooth(heights, 15);
});
