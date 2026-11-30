// Where the cursor lands as what was asked for arrives. A page reached by the header's logo still
// takes it, though the header stays through the navigation and Chromium leaves the focus on the
// link pressed: the focus is where the person left it to ask for the page. The date reader's
// question takes it from the text box or the button that sent the phrase, but neither it nor the
// days a reading marks take it from the account menu opened while the phrase was read. The API is
// answered here, so this runs against any URL.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';

test('back on the home page by the logo, the cursor is in the first step’s title', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'layout desktop',
    'once, with the laptop, where the card takes the cursor',
  );
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.goto('/privacy');
  const logo = page.locator('app-header a.logo-link');

  await logo.click();

  await expect(page.getByRole('textbox', { name: '¿Qué organizamos?' })).toBeFocused();
});

/** The reading of "el viernes a las 8": one question, whether in the morning or the afternoon. */
const ONE_QUESTION = {
  options: [
    { dates: { kind: 'single', date: '2026-06-19' }, time: { kind: 'question', question: 0 } },
  ],
  questions: [
    {
      fragment: 'a las 8',
      dates: ['2026-06-19'],
      morning: { kind: 'single', at: '08:00' },
      afternoon: { kind: 'single', at: '20:00' },
    },
  ],
  notices: [],
  timesLeftOut: [],
  questionsNotAsked: [],
};

/** The reading of "el viernes": its day, with nothing to ask. */
const ONE_DAY = {
  options: [{ dates: { kind: 'single', date: '2026-06-19' }, time: null }],
  questions: [],
  notices: [],
  timesLeftOut: [],
  questionsNotAsked: [],
};

/**
 * Opens the smart calendar of the dates step, its reading answered with `reading` once the
 * returned function is called, and writes the phrase.
 */
async function writePhrase(page: Page, reading: object = ONE_QUESTION): Promise<() => void> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/date-interpretations', async (route) => {
    await released;
    await route.fulfill({ json: reading });
  });
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.goto('/');
  await currentStep(page).getByLabel('¿Qué organizamos?').fill('Cena de verano');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await currentStep(page)
    .getByRole('button', { name: 'Generar fechas con IA', exact: true })
    .click();
  await currentStep(page).locator('app-phrase-box').getByRole('textbox').fill('el viernes a las 8');
  return release;
}

function firstAnswer(page: Page): Locator {
  return currentStep(page).locator('app-time-questions button').first();
}

test('the date reader’s question takes the cursor from the text box the phrase was sent from', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  const release = await writePhrase(page);

  await page.keyboard.press('Enter');
  release();

  await expect(firstAnswer(page)).toBeFocused();
});

test('the date reader’s question takes the cursor from the button that sent the phrase', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  const release = await writePhrase(page);

  await currentStep(page).getByRole('button', { name: 'Generar fechas', exact: true }).click();
  release();

  await expect(firstAnswer(page)).toBeFocused();
});

test('the account menu opened while the phrase is read stays open as the question arrives', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
  const release = await writePhrase(page);
  await page.keyboard.press('Enter');
  const toggle = page.locator('app-account-menu button.account');
  await toggle.click();
  await expect(page.locator('#account-menu')).toBeVisible();

  release();
  await expect(firstAnswer(page)).toBeVisible();
  // A frame after the question's: the answer would have taken the cursor by then.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

  await expect(page.locator('#account-menu')).toBeVisible();
  await expect(toggle).toBeFocused();
});

test('the account menu opened while the phrase is read stays open as its days arrive', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
  const release = await writePhrase(page, ONE_DAY);
  await page.keyboard.press('Enter');
  const toggle = page.locator('app-account-menu button.account');
  await toggle.click();
  await expect(page.locator('#account-menu')).toBeVisible();

  release();
  await expect(currentStep(page).locator('app-phrase-box')).toHaveCount(0);
  // A frame after the calendar's: its day would have taken the cursor by then.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

  await expect(page.locator('#account-menu')).toBeVisible();
  await expect(toggle).toBeFocused();
});
