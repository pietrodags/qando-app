import { expect, test } from '@playwright/test';
import { expectAccessible } from '../accessibility.js';
import { expectEveryStopShowsFocus } from './focus.js';
import { sidewaysOverflow } from './page-overflow.js';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.goto('/assistants');
  await expect(page.getByRole('heading', { name: 'qando en tu IA' })).toBeVisible();
});

test('The page passes axe', async ({ page }) => {
  await expectAccessible(page);
});

test('The page is used with the keyboard alone, every stop showing the focus', async ({ page }) => {
  expect(await expectEveryStopShowsFocus(page)).toEqual([
    'qando',
    'Entrar',
    'Conectar con Claude',
    'Copiar',
    'Abrir ChatGPT',
    'Privacidad y condiciones',
    'soporte@qando.app',
  ]);
});

test('On the narrowest phone, the ways to connect stay within the card', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });

  expect(await sidewaysOverflow(page)).toBe(0);
  const card = (await page.locator('article').boundingBox())!;
  for (const piece of [
    page.getByRole('link', { name: 'Conectar con Claude' }),
    page.getByRole('button', { name: 'Copiar' }),
    page.getByRole('link', { name: 'Abrir ChatGPT' }),
  ]) {
    const { x, width } = (await piece.boundingBox())!;
    expect(x + width).toBeLessThan(card.x + card.width);
  }
});

test('No raised button is so close to what follows that its shadow falls on it', async ({
  page,
}) => {
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  const claude = await box('.way:nth-of-type(1) .way-in');
  const chatGpt = await box('.way:nth-of-type(2) > p');
  const well = await box('.address');
  const open = await box('.way:nth-of-type(2) .way-in');
  const next = await box('ol > li:nth-child(2)');

  expect(chatGpt.y - (claude.y + claude.height)).toBeGreaterThanOrEqual(22);
  expect(open.y - (well.y + well.height)).toBeGreaterThanOrEqual(22);
  expect(next.y - (open.y + open.height)).toBeGreaterThanOrEqual(22);
});
