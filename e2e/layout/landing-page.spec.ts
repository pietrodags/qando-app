import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessibility.js';
import { expectEveryStopShowsFocus } from './focus.js';
import { sidewaysOverflow } from './page-overflow.js';
import { expectReadable } from './screen-colours.js';

/** What large words need (WCAG 1.4.3). */
const LARGE = 3;

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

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

function toConnect(page: Page): Locator {
  return page.getByRole('link', { name: 'Conectar una IA' });
}

function connecting(page: Page): Locator {
  return page.getByRole('region', { name: 'O pídeselo a tu IA' });
}

function chatGpt(page: Page): Locator {
  return page.getByRole('button', { name: 'Conectar con ChatGPT' });
}

function help(page: Page): Locator {
  return page.locator('#chatgpt-help');
}

async function toTheEnd(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
}

async function box(piece: Locator) {
  const found = await piece.boundingBox();
  if (!found) throw new Error(`${piece.toString()} is not drawn`);
  return found;
}

test('The landing never scrolls sideways, at any width, with the help for ChatGPT too', async ({
  page,
}) => {
  expect(await sidewaysOverflow(page)).toBe(0);

  await chatGpt(page).click();
  await expect(help(page)).toBeVisible();

  expect(await sidewaysOverflow(page)).toBe(0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await sidewaysOverflow(page)).toBe(0);
});

test("The app's own header and waves' button are not on the landing", async ({ page }) => {
  await expect(page.locator('app-header')).toHaveCount(0);
  await expect(page.locator('app-waves-background')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Animar el fondo' })).toHaveCount(0);
});

test('"Conectar una IA" leads to the last screen, under the account\'s corner, and gives it the focus', async ({
  page,
}) => {
  const url = page.url();
  await toConnect(page).click();

  await expect(connecting(page)).toBeFocused();
  expect(page.url()).toBe(`${url}#ia`);
  const signIn = await box(page.getByRole('link', { name: 'Entrar' }));
  const block = await box(connecting(page));
  expect(block.y).toBeGreaterThanOrEqual(signIn.y + signIn.height);
  expect(block.y).toBeLessThan(signIn.y + signIn.height + 60);
  await expect(page.getByRole('heading', { name: '¿Cuándo quedamos?' })).not.toBeInViewport();
});

test('The words of the header are drawn as thick as the line of the icon beside them', async ({
  page,
}) => {
  const line = await page
    .getByRole('link', { name: 'Entrar' })
    .locator('svg')
    .evaluate((icon) => parseFloat(getComputedStyle(icon).strokeWidth));

  const thickness = await toConnect(page).evaluate(async (link) => {
    const { fontFamily, fontSize, fontWeight } = getComputedStyle(link);
    // The stem of an "l" a thousand pixels tall, in the thousandths of its size.
    const font = `${fontWeight} 1000px ${fontFamily}`;
    await document.fonts.load(font, 'l');
    const drawing = new OffscreenCanvas(1000, 1000).getContext('2d')!;
    drawing.font = font;
    drawing.fillText('l', 200, 1000);
    const { data } = drawing.getImageData(0, 650, 1000, 1);
    const inked = data.filter((value, at) => at % 4 === 3 && value >= 128).length;
    return (inked / 1000) * parseFloat(fontSize);
  });

  expect(Math.abs(thickness - line)).toBeLessThan(0.05);
});

test('"Entrar" stays where it is as the page scrolls', async ({ page }) => {
  const signIn = page.getByRole('link', { name: 'Entrar' });
  const before = await box(signIn);

  await toTheEnd(page);

  expect(await box(signIn)).toEqual(before);
});

test('The date and the time never stand on anything else', async ({ page }) => {
  const [start, end] = await page.locator('time').all();
  if (!start || !end) throw new Error('There are not two dates');
  const title = await box(page.getByRole('heading', { name: '¿Cuándo quedamos?' }));
  const shown = await box(start);
  expect(shown.y + shown.height).toBeLessThanOrEqual(title.y);

  await toTheEnd(page);

  const foot = await box(end);
  const privacy = await box(page.getByRole('link', { name: 'Privacidad y condiciones' }));
  const apart = foot.y + foot.height <= privacy.y || foot.x >= privacy.x + privacy.width;
  expect(apart).toBe(true);
});

test('On a phone on its side, the date and the time stay over the title', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });

  await expect(async () => {
    const date = await box(page.locator('.hero time'));
    const title = await box(page.getByRole('heading', { name: '¿Cuándo quedamos?' }));
    expect(date.y + date.height).toBeLessThan(title.y);
  }).toPass({ timeout: 2000 });
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  for (const words of ['¿Cuándo quedamos?', 'O pídeselo a tu IA']) {
    test(`The waves move under the pointer on "${words}"`, async ({ page }) => {
      const waves = page.locator('app-waves-background svg.scene path');
      await expect(waves.first()).toBeAttached();
      const heading = page.getByRole('heading', { name: words });
      await heading.scrollIntoViewIfNeeded();
      const drawing = () =>
        waves.evaluateAll((paths) => paths.map((path) => path.getAttribute('d')).join());
      const still = await drawing();

      await heading.hover();
      await heading.hover({ position: { x: 4, y: 4 } });

      await expect.poll(drawing).not.toBe(still);
    });
  }
});

test('The help for ChatGPT comes whole over what follows, and stays while its words are pressed', async ({
  page,
}) => {
  await toConnect(page).click();
  await chatGpt(page).click();

  await expect(page.getByRole('button', { name: 'Copiada' })).toBeVisible();
  const address = help(page).locator('code');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await address.textContent(),
  );
  // Scrolled to and pressed: anything over it would take the press.
  await address.click();
  await expect(help(page)).toBeVisible();
  await help(page).getByRole('link', { name: 'Abrir ChatGPT' }).click({ trial: true });

  await connecting(page).getByRole('heading').click();
  await expect(help(page)).toHaveCount(0);
});

test('The landing is used with the keyboard alone, every stop showing the focus', async ({
  page,
}) => {
  expect(await expectEveryStopShowsFocus(page)).toEqual([
    'qando',
    'Conectar una IA',
    'Entrar',
    'Crear un evento',
    'Conectar con Claude',
    'Conectar con ChatGPT',
    'Crear un evento',
    'Privacidad y condiciones',
  ]);
});

test('The help for ChatGPT is reached right after its button, and Escape puts it away', async ({
  page,
}) => {
  await chatGpt(page).focus();
  await page.keyboard.press('Enter');
  await expect(help(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(help(page).getByRole('button')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(help(page).getByRole('link', { name: 'Abrir ChatGPT' })).toBeFocused();

  await page.keyboard.press('Escape');

  await expect(help(page)).toHaveCount(0);
  await expect(chatGpt(page)).toBeFocused();
});

test('The landing passes axe, with the help for ChatGPT too', async ({ page }) => {
  await expectAccessible(page);
  await chatGpt(page).click();
  await expect(page.getByRole('button', { name: 'Copiada' })).toBeVisible();
  await expectAccessible(page);
});

test('The words on the drawing read at 4.5:1 on every colour behind them, on the first screen and on the last', async ({
  page,
}) => {
  await expect(page.locator('app-waves-background svg.scene g path').first()).toBeAttached();
  const heading = (name: string) => page.getByRole('heading', { name });
  const pieces: [Locator, number][] = [
    [toConnect(page), 4.5],
    [page.getByRole('link', { name: 'Entrar' }), 4.5],
    [heading('¿Cuándo quedamos?'), LARGE],
    [page.locator('.hero .lead').first(), 4.5],
    [page.locator('.hero .lead').last(), 4.5],
    [page.locator('.hint'), 4.5],
  ];
  for (const [words, ratio] of pieces) await expectReadable(page, words, ratio);

  await toTheEnd(page);
  const last: [Locator, number][] = [
    [heading('Pon fecha a tu próximo plan'), LARGE],
    [page.getByRole('link', { name: 'Privacidad y condiciones' }), 4.5],
    [connecting(page).locator('.lead'), 4.5],
    [heading('O pídeselo a tu IA'), LARGE],
  ];
  for (const [words, ratio] of last) {
    await words.scrollIntoViewIfNeeded();
    await expectReadable(page, words, ratio);
  }
});
