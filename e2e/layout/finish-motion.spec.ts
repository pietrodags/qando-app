// The wizard writes nothing to the database: its API is answered here.
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import {
  expectGlides,
  expectShadowRoomUnderArrows,
  expectSmooth,
  framesStepped,
  framesWhile,
  linesUnderCode,
  nextFrames,
} from './card-frames.js';

// With motion: it watches the card as it grows and shrinks.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const ANA = { name: 'Ana', email: 'ana@example.com' };
const NAMELESS = { ...ANA, name: '' };

/**
 * Through the wizard to its last step, for an event on Saturday 20 June, with `account` signed in
 * until "Cerrar sesión". A code asked is "sent"; "Crear" fails.
 */
async function toLastStep(page: Page, account: typeof ANA | null = null): Promise<void> {
  let signedIn = account;
  await page.route('**/api/**', (route) => route.fulfill({ status: 500, json: {} }));
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: signedIn }));
  await page.route('**/api/auth/sign-out', (route) => {
    signedIn = null;
    return route.fulfill({ json: { signedOut: true } });
  });
  await page.route('**/api/auth/sign-in-code', (route) =>
    route.fulfill({ json: { sent: true, resendAfterSeconds: 30 } }),
  );
  // A clock that runs: the motion counts its time by it.
  await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/new');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page)).toHaveAccessibleName('último paso');
  await stepsSettled(page);
}

/** Once nothing in the step glides, unfolds or fades. */
async function still(page: Page): Promise<void> {
  // A glide starts only with the render after the change that makes it.
  await nextFrames(page);
  await expect(currentStep(page).locator('[style*="height"], [style*="opacity"]')).toHaveCount(0);
}

function cards(frames: readonly { readonly card: number }[]): number[] {
  return frames.map(({ card }) => card);
}

function unders(frames: readonly { readonly under: number }[]): number[] {
  return frames.map(({ under }) => under);
}

function expectStill(lengths: readonly number[]): void {
  for (const [place, length] of lengths.entries())
    expect(Math.abs(length - (lengths[0] ?? NaN)), `frame ${String(place)}`).toBeLessThan(1);
}

async function create(page: Page): Promise<void> {
  await currentStep(page).getByRole('button', { name: 'Crear', exact: true }).click();
}

test('the warning of a deadline after the first date unfolds, and folds as the deadline comes back before it', async ({
  page,
}) => {
  await toLastStep(page, ANA);
  const day = currentStep(page).getByRole('combobox', { name: 'Día', exact: true });
  const warning = currentStep(page).locator('.warning');

  const came = await framesWhile(page, '.row', async () => {
    await day.selectOption('25');
  });
  await expect(warning).toHaveCount(1);
  expectSmooth(cards(came), 30);
  expectSmooth(unders(came), 30);
  await still(page);

  const gone = await framesWhile(page, '.row', async () => {
    await day.selectOption('18');
  });
  await expect(warning).toHaveCount(0);
  expectSmooth(cards(gone), -30);
  expectSmooth(unders(gone), -30);
});

test('signing out glides from the account to the email field', async ({ page }) => {
  await toLastStep(page, ANA);

  const frames = await framesWhile(page, '.nav', async () => {
    await currentStep(page).getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(currentStep(page).getByRole('textbox', { name: /^Tu email/ })).toHaveCount(1);
    // Both while the clock is held: what goes stays on the page until its fade has ended.
    await expect(currentStep(page).getByText(ANA.email, { exact: true })).toHaveCount(1);
  });
  expectSmooth(cards(frames), 30);
  expectSmooth(unders(frames), 30);
  await still(page);
  await expect(currentStep(page).getByText(ANA.email, { exact: true })).toHaveCount(0);
});

test('the email refused is said at once in the room its hint keeps, the card as tall as before', async ({
  page,
}) => {
  await toLastStep(page);
  const step = currentStep(page);
  const email = step.getByRole('textbox', { name: /^Tu email/ });
  await email.fill('ana@');
  const hint = step.getByText('Te enviaremos un código para confirmar tu email.', { exact: true });
  const refused = step.getByRole('alert').filter({
    hasText: 'Revisa el email: no parece una dirección completa.',
  });

  const said = await framesWhile(page, '.nav', async () => {
    await create(page);
    // While the clock is held: nothing fades.
    await expect(refused).toBeVisible();
    await expect(hint).toBeHidden();
  });
  expectStill(cards(said));
  expectStill(unders(said));

  const unsaid = await framesWhile(page, '.nav', async () => {
    await email.press('m');
    await expect(hint).toBeVisible();
    await expect(refused).toHaveCount(0);
  });
  expectStill(cards(unsaid));
  expectStill(unders(unsaid));
});

test('the name refused is said at once in the room kept under it, the card as tall as before', async ({
  page,
}) => {
  await toLastStep(page, NAMELESS);
  const step = currentStep(page);
  const said = step.locator('#organizer-name-error');

  const came = await framesWhile(page, '.nav', async () => {
    await create(page);
    await expect(said).toBeVisible();
  });
  expectStill(cards(came));
  expectStill(unders(came));

  const gone = await framesWhile(page, '.nav', async () => {
    await step.getByLabel(/^Tu nombre/).press('A');
    await expect(said).toHaveCount(0);
  });
  expectStill(cards(gone));
  expectStill(unders(gone));
});

test('the step glides from its fields to the code and back, each fading into the other', async ({
  page,
}) => {
  await toLastStep(page);
  const step = currentStep(page);
  await step.getByRole('textbox', { name: /^Tu email/ }).fill(ANA.email);
  // Out of the accessibility tree as it goes: no role finds it then.
  const code = step.locator('app-sign-in-code');
  const fields = step.locator('#event-email');

  const toCode = await framesWhile(page, 'app-wizard-finish', async () => {
    await create(page);
    await expect(code).toHaveCount(1);
    await expect(fields).toHaveCount(1);
  });
  expectSmooth(cards(toCode), -60);
  await still(page);
  await expect(fields).toHaveCount(0);

  const back = await framesWhile(page, 'app-wizard-finish', async () => {
    await step.getByRole('button', { name: 'Cambiar email', exact: true }).click();
    await expect(fields).toHaveCount(1);
    await expect(code).toHaveCount(1);
  });
  expectSmooth(cards(back), 60);
  await still(page);
  await expect(code).toHaveCount(0);
});

test('the lines under the code follow its line as a check that failed takes its place, frame by frame', async ({
  page,
}) => {
  await toLastStep(page);
  let answer = (): void => undefined;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/api/auth/sign-in', async (route) => {
    await answered;
    await route.fulfill({ status: 500, json: {} });
  });
  const step = currentStep(page);
  await step.getByRole('textbox', { name: /^Tu email/ }).fill(ANA.email);
  await create(page);
  await step.getByLabel('Código', { exact: true }).fill('482915');
  await expect(step.locator('.checking')).toBeVisible();
  await still(page);

  const tops = await framesStepped(
    page,
    await linesUnderCode(step),
    async () => {
      answer();
      await expect(step.getByText('No se ha podido comprobar el código.')).toBeVisible();
    },
    600,
  );

  expectGlides(tops);
});

/** To the code step, its code right but its account, without a name, not told yet. */
async function toRightCode(page: Page): Promise<{ tellAccount: () => void }> {
  await toLastStep(page);
  const step = currentStep(page);
  await step.getByRole('textbox', { name: /^Tu email/ }).fill(ANA.email);
  await create(page);
  let tellAccount = (): void => undefined;
  const told = new Promise<void>((resolve) => {
    tellAccount = resolve;
  });
  await page.route('**/api/auth/sign-in', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/auth/session', async (route) => {
    await told;
    await route.fulfill({ json: NAMELESS });
  });
  await step.getByLabel('Código', { exact: true }).fill('482915');
  await expect(step.locator('.checking')).toBeVisible();
  await still(page);
  return { tellAccount };
}

test('the name takes the place of the lines about another code in one glide, the line under the code by cut', async ({
  page,
}) => {
  const { tellAccount } = await toRightCode(page);
  const step = currentStep(page);
  const line = step.locator('.line');
  const top = (await line.boundingBox())?.height;

  const frames = await framesWhile(page, 'app-code-step > .line', async () => {
    tellAccount();
    await expect(step.getByLabel(/^Tu nombre/)).toBeFocused();
    // While the clock is held: nothing of the line fades.
    await expect(step.locator('.checking')).toHaveCount(0);
    await expect(step.getByText('Código correcto. Solo falta tu nombre.')).toBeVisible();
  });
  expectSmooth(cards(frames), 30);
  await still(page);
  expect((await line.boundingBox())?.height).toBeCloseTo(top ?? NaN, 0);
  await expect(step.getByRole('button', { name: /Reenviar código/ })).toHaveCount(0);
});

test('"Crear evento" keeps its width while the event is on its way', async ({ page }) => {
  const { tellAccount } = await toRightCode(page);
  tellAccount();
  const step = currentStep(page);
  await step.getByLabel(/^Tu nombre/).fill('Ana');
  await still(page);
  const button = step.locator('.create');
  const before = await button.boundingBox();
  await page.route('**/api/me', () => undefined);

  await button.click();

  await expect(button).toHaveAccessibleName('Creando…');
  expect((await button.boundingBox())?.width).toBeCloseTo(before?.width ?? NaN, 0);
});

test('a failed create unfolds its notice under the arrows, a shadow’s room below them', async ({
  page,
}) => {
  await toLastStep(page, ANA);
  const failure = currentStep(page).locator('.failure');

  const came = await framesWhile(page, '.nav', async () => {
    await create(page);
    await expect(failure).toHaveCount(1);
  });
  expectSmooth(cards(came), 30);
  await still(page);

  await expectShadowRoomUnderArrows(page, failure);
});
