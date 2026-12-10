// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Page, type Route, test } from '@playwright/test';

const eventId = 'm'.repeat(22);
const resultsId = 'r'.repeat(22);
const option = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };
const common = { title: 'Cena de verano', timeZone: 'Europe/Madrid', voters: 2 };

/** The event confirmed, with a link to its results at the end of its management page. */
const event = {
  ...common,
  deadline: '2026-07-01',
  state: 'confirmed',
  options: [option],
  confirmedOption: option,
  recommendedOptionIds: [],
  participationId: eventId,
  resultsId,
  emails: [],
};

const results = {
  ...common,
  final: true,
  outcome: 'one',
  attending: 2,
  notAttending: 0,
  winnersListed: true,
  winners: [{ option, preferred: 1, available: 1, unavailable: 0 }],
  alternatives: [],
  confirmedOption: null,
};

function scrolled(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY);
}

async function expectScrolled(page: Page, to: number): Promise<void> {
  await expect(async () => {
    expect(Math.abs((await scrolled(page)) - to)).toBeLessThan(1);
  }).toPass();
}

/** Scrolls the page as far as it goes; returns how far that is. */
async function toTheEnd(page: Page): Promise<number> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  return scrolled(page);
}

test.describe('From the landing', () => {
  test.skip(
    ({ baseURL }) => !baseURL?.includes('localhost'),
    'the landing is still at an address that only the development build has',
  );

  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
    await page.goto('/dev/landing');
    await expect(page.getByRole('heading', { name: '¿Cuándo quedamos?' })).toBeVisible();
  });

  test('a page opened from a link shows from its top, and "back" returns to where the landing was', async ({
    page,
  }) => {
    const left = await toTheEnd(page);
    expect(left).toBeGreaterThan(0);

    await page.getByRole('link', { name: 'Privacidad y condiciones' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
    expect(await scrolled(page)).toBe(0);

    await page.goBack();
    await expect(page.getByRole('heading', { name: '¿Cuándo quedamos?' })).toBeAttached();
    await expectScrolled(page, left);
  });

  test('"back" from its block for the assistants returns to its top', async ({ page }) => {
    await page.getByRole('link', { name: 'Conectar una IA' }).click();
    await expect(page.getByRole('region', { name: 'O pídeselo a tu IA' })).toBeFocused();
    expect(await scrolled(page)).toBeGreaterThan(0);

    await page.goBack();
    await expectScrolled(page, 0);
  });
});

test('"back" returns to where a page was once what it shows arrives, and "forward" too', async ({
  page,
}) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 400 });
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  // Until each answer arrives, the page is too short to be scrolled.
  const answer = (json: object) => async (route: Route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ json });
  };
  await page.route(`**/api/events/${eventId}`, answer(event));
  await page.route(`**/api/results/${resultsId}`, answer(results));
  const managed = page.locator('app-manage-page').getByRole('heading', { level: 1 });
  const shown = page.locator('app-results-page').getByRole('heading', { level: 1 });

  await page.goto(`/manage/${eventId}`);
  await expect(managed).toBeVisible();
  const manageLeft = await toTheEnd(page);
  expect(manageLeft).toBeGreaterThan(0);

  await page.locator('app-manage-page a[href^="/results/"]').last().click();
  await expect(shown).toBeVisible();
  expect(await scrolled(page)).toBe(0);
  const resultsLeft = await toTheEnd(page);
  expect(resultsLeft).toBeGreaterThan(0);

  await page.goBack();
  await expect(managed).toBeAttached();
  await expectScrolled(page, manageLeft);

  await page.goForward();
  await expect(shown).toBeAttached();
  await expectScrolled(page, resultsLeft);
});
