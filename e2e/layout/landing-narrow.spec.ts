import { expect, type Page, test } from '@playwright/test';
import { classicScrollbars } from './classic-scrollbars.js';
import { sidewaysOverflow } from './page-overflow.js';

// The narrowest page: a 320 px window that keeps its scrollbars' room leaves 290 px.
test.use({ launchOptions: classicScrollbars() });

test.beforeEach(async ({ page }) => {
  // The widest date and time the landing's two pills can say.
  await page.clock.setFixedTime(new Date('2026-09-30T23:59:00+02:00'));
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '¿Cuándo quedamos?' })).toBeVisible();
});

async function dates(page: Page): Promise<string[]> {
  return page.locator('time').evaluateAll((times) => times.map((time) => time.innerText));
}

test('The landing never scrolls sideways, at any width, with the help for ChatGPT too', async ({
  page,
}) => {
  expect(await sidewaysOverflow(page)).toBe(0);

  await page.getByRole('button', { name: 'Conectar con ChatGPT' }).click();
  await expect(page.locator('#chatgpt-help')).toBeVisible();

  expect(await sidewaysOverflow(page)).toBe(0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await sidewaysOverflow(page)).toBe(0);
});

test('Under 360 px the date says its names short, at the top and at the foot, and in full from 360 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 359, height: 640 });
  expect(await dates(page)).toEqual(['mié 30 sept - 23:59', 'mié 30 sept - 23:59']);

  await page.setViewportSize({ width: 360, height: 640 });
  expect(await dates(page)).toEqual([
    'miércoles 30 septiembre - 23:59',
    'miércoles 30 septiembre - 23:59',
  ]);
});

test('Under 360 px the header has no link, and from 360 px its link is clear of the logo', async ({
  page,
}) => {
  const links = page.locator('header nav a:visible');

  await page.setViewportSize({ width: 359, height: 640 });
  await expect(links).toHaveCount(0);

  await page.setViewportSize({ width: 360, height: 640 });
  await expect(links).toHaveCount(1);
  const logo = await page.locator('header .logo').boundingBox();
  const link = await links.boundingBox();
  expect(link!.x - (logo!.x + logo!.width)).toBeGreaterThanOrEqual(15);
});
