// Nothing is stored or sent: the wizard writes nothing to the database until "Crear" is pressed,
// and the sign-in code and the voting page's event are answered here.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { openDates } from './times-step.js';

const participationId = 'p'.repeat(22);

const event = {
  title: 'Cena de verano',
  organizerName: 'Ana',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  anonymous: false,
  voterIdentity: 'named',
  state: 'open',
  options: [
    {
      id: '6f1c2a52-8d4e-4f0b-9a57-1d2e3f4a5b6c',
      dates: { kind: 'single', date: '2026-07-06' },
      time: null,
    },
  ],
  confirmedOption: null,
};

/** The look of the typed text: `--q-font-ui`, `--q-fw-semibold`, `--q-text-typed`. */
async function typedText(field: Locator) {
  return field.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      family: style.fontFamily.split(',')[0]?.trim(),
      weight: style.fontWeight,
      colour: style.color,
    };
  });
}

async function ring(field: Locator): Promise<string> {
  return field.evaluate((element) => getComputedStyle(element).outlineStyle);
}

async function expectTextField(page: Page, field: Locator, firstCharacter: string): Promise<void> {
  if (await field.evaluate((element) => element === document.activeElement)) {
    expect(await ring(field), 'no ring on load').toBe('none');
  }

  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await field.click();
  await expect(field).toBeFocused();
  expect(await ring(field), 'no ring after a click').toBe('none');

  await page.keyboard.type(firstCharacter);
  expect(await ring(field), 'no ring while typing after a click').toBe('none');
  expect(await typedText(field)).toEqual({
    family: '-apple-system',
    weight: '600',
    colour: 'rgb(108, 108, 108)',
  });

  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(field).toBeFocused();
  expect(await ring(field), 'the ring after Shift+Tab').toBe('solid');

  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await field.click();
  expect(await ring(field), 'no ring after a click that follows the keyboard').toBe('none');
}

// Chromium's own grey reads at 4.5:1 on these fields; Safari's and Firefox's do not.
async function expectExampleInFieldsGrey(field: Locator): Promise<void> {
  const [example, grey] = await field.evaluate((element) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--q-text-subtle)';
    document.body.append(probe);
    const colours = [
      getComputedStyle(element, '::placeholder').color,
      getComputedStyle(probe).color,
    ];
    probe.remove();
    return colours;
  });
  expect(example).toBe(grey);
}

test("the wizard's title: typed text and the keyboard-only ring", async ({ page }) => {
  await page.goto('/new');
  await expectTextField(page, page.getByLabel('¿Qué organizamos?'), 'C');
});

test("the wizard's last step, the organizer's name: typed text and the keyboard-only ring", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  // An account without a name: only it is asked for one.
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: '', email: 'ana@example.com' } }),
  );
  await page.goto('/new');
  await page.getByLabel('¿Qué organizamos?').fill('Cena de verano');
  // The step's own "Siguiente": the step before keeps its own on screen while it folds away.
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await page.getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expectTextField(page, page.getByLabel('Tu nombre, para comunicárselo a los demás.'), 'L');
});

test("the example in the wizard's email field is in the fields' grey, not the browser's own", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/new');
  await page.getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await page.getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  const field = page.getByLabel('Tu email, para recibir un resumen y los resultados.');
  await expect(field).toHaveAttribute('placeholder', 'tu@email.com');
  await expectExampleInFieldsGrey(field);
});

test("the example in the phrase box is in the fields' grey, not the browser's own", async ({
  page,
}) => {
  await openDates(page);
  await currentStep(page)
    .getByRole('button', { name: 'Generar fechas con IA', exact: true })
    .click();
  const box = currentStep(page).locator('app-phrase-box').getByRole('textbox');
  await expect(box).toHaveAttribute('placeholder', /\S/);
  await expectExampleInFieldsGrey(box);
});

test('the sign-in fields: typed text and the keyboard-only ring', async ({ page }) => {
  await page.route('**/api/auth/sign-in-code', (route) =>
    route.fulfill({ json: { sent: true, resendAfterSeconds: 30 } }),
  );
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  const email = page.getByLabel('Tu email');
  await expectTextField(page, email, 'a');

  await email.fill('ana@example.com');
  await page.getByRole('button', { name: 'Enviar código' }).click();
  await expect(page.getByRole('heading', { name: 'Escribe el código' })).toBeVisible();
  const code = page.getByLabel('Código');
  await expectExampleInFieldsGrey(code);
  await expectTextField(page, code, '4');
});

test("the voter's name: typed text and the keyboard-only ring", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.route(`**/api/public/events/${participationId}`, (route) =>
    route.fulfill({ json: event }),
  );
  await page.goto(`/vote/${participationId}`);
  await expect(page.getByRole('heading', { name: 'Cena de verano' })).toBeVisible();
  await expectTextField(page, page.getByLabel('Escribe tu nombre para votar'), 'L');
});
