// The API is answered here, so this runs against any URL.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { settled } from '../settled.js';
import { sidewaysOverflow } from './page-overflow.js';

// Transitions end at once, so the trash's look is read where it ends.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

interface Look {
  readonly opacity: string;
  readonly colour: string;
  readonly background: string;
  readonly transform: string;
}

function look(trash: Locator): Promise<Look> {
  return trash.evaluate((element) => {
    const { opacity, color, backgroundColor, transform } = getComputedStyle(element);
    return { opacity, colour: color, background: backgroundColor, transform };
  });
}

const nothing = 'rgba(0, 0, 0, 0)';

const ana = { name: 'Ana', email: 'ana@example.com' };

/**
 * Holds back the script holding `selector`'s component (the page's code, which arrives on its
 * own) until the returned function is called.
 */
async function holdCodeOf(page: Page, selector: string): Promise<() => void> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname.endsWith('.js'),
    async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes(selector)) await released;
      await route.fulfill({ response, body });
    },
  );
  return release;
}

test('the trash beside the email is the wizard’s: grey, red under the mouse, no circle, its tooltip red', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
  await page.goto('/new');
  await page.locator('app-account-menu button.account').click();
  const trash = page.getByRole('button', { name: 'Eliminar mi cuenta' });

  await page.mouse.move(640, 600);
  await expect.poll(async () => (await look(trash)).opacity).toBe('0');

  await page.getByText('ana@example.com').hover();
  await expect
    .poll(() => look(trash))
    .toEqual({ opacity: '1', colour: 'rgb(85, 85, 85)', background: nothing, transform: 'none' });

  await trash.hover();
  await expect
    .poll(() => look(trash))
    .toEqual({
      opacity: '1',
      colour: 'rgb(251, 0, 0)',
      background: nothing,
      transform: 'matrix(1.1, 0, 0, 1.1, 0, 0)',
    });
  // The red of text: the trash's own is too light for words this small.
  // Hidden from screen readers, which hear the trash's name.
  const tooltip = page.locator('app-tooltip');
  await expect(tooltip).toHaveText('Eliminar mi cuenta');
  await expect(tooltip).toHaveCSS('color', 'rgb(230, 0, 0)');

  // Before the trash, centred on its height, its stem reaching the trash's edge.
  const tip = await tooltip.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return { left, right, top, bottom };
  });
  const at = await trash.evaluate((element) => {
    const { left, top, bottom } = element.getBoundingClientRect();
    return { left, top, bottom };
  });
  expect(tip.right).toBeLessThan(at.left);
  expect(at.left - tip.right).toBeLessThanOrEqual(10);
  expect(Math.abs((tip.top + tip.bottom) / 2 - (at.top + at.bottom) / 2)).toBeLessThanOrEqual(1);
  // Over none of the menu's items.
  for (const item of await page.locator('app-account-menu .item').all()) {
    const box = await item.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return { top, bottom };
    });
    expect(box.top >= tip.bottom || box.bottom <= tip.top).toBe(true);
  }

  // With the mouse on the tip, to read it, the trash it speaks of is still there.
  await page.mouse.move(tip.left + 6, tip.top + 4, { steps: 8 });
  await expect(tooltip).toHaveText('Eliminar mi cuenta');
  await expect.poll(async () => (await look(trash)).opacity).toBe('1');
});

test('the trash’s tooltip stays before it when its text widens late, and the trash takes a click', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'layout desktop', 'once, with the laptop');
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
  await page.goto('/new');
  await page.locator('app-account-menu button.account').click();
  await page.getByText('ana@example.com').hover();
  const trash = page.getByRole('button', { name: 'Eliminar mi cuenta' });
  await trash.hover();
  const tooltip = page.locator('app-tooltip');
  await expect(tooltip).toHaveText('Eliminar mi cuenta');

  // Its typeface arrives once it is shown, wider than the one it was placed with; the menu and
  // the email's row keep their size.
  await tooltip.evaluate((element) => {
    element.style.letterSpacing = '0.25em';
  });

  const measure = (): Promise<{ stem: number; clickable: boolean }> =>
    trash.evaluate((element) => {
      const tip = document.querySelector('app-tooltip')!.getBoundingClientRect();
      const { left, top, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      return { stem: left - tip.right, clickable: hit !== null && element.contains(hit) };
    });
  // Placed again once it is seen wider: nothing lies over the trash, and its stem still reaches
  // the trash's edge.
  await expect.poll(async () => (await measure()).clickable).toBe(true);
  const { stem } = await measure();
  expect(stem).toBeGreaterThan(0);
  expect(stem).toBeLessThanOrEqual(10);
});

test('opened before the first step’s card arrives, it stays open, the cursor left on its button', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'layout desktop',
    'once, with the laptop, where the card takes the cursor',
  );
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: ana }));
  const release = await holdCodeOf(page, 'app-wizard-details');
  await page.goto('/new', { waitUntil: 'domcontentloaded' });
  const toggle = page.locator('app-account-menu button.account');
  await toggle.click();
  await expect(page.locator('#account-menu')).toBeVisible();

  release();
  const title = page.getByRole('textbox', { name: '¿Qué organizamos?' });
  await expect(title).toBeVisible();
  // A frame after the card's: the field would have taken the cursor by then.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

  await expect(page.locator('#account-menu')).toBeVisible();
  await expect(toggle).toBeFocused();
});

test('pressed on its email before the first step’s card arrives, it stays open, holding the cursor unseen', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'layout desktop',
    'once, with the laptop, where the card takes the cursor',
  );
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: ana }));
  const release = await holdCodeOf(page, 'app-wizard-details');
  await page.goto('/new', { waitUntil: 'domcontentloaded' });
  await page.locator('app-account-menu button.account').click();
  const menu = page.locator('#account-menu');
  // The email cannot take the cursor: the press is on the menu itself.
  await menu.getByText(ana.email).click();

  release();
  await expect(page.getByRole('textbox', { name: '¿Qué organizamos?' })).toBeVisible();
  // A frame after the card's: the field would have taken the cursor by then.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

  await expect(menu).toBeVisible();
  await expect(menu).toBeFocused();
  // No ring: the mouse brought the cursor there.
  expect(await menu.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none');
});

test('opened before the voting page’s event arrives, it stays open, the cursor left on its button', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'layout desktop',
    'once, with the laptop, where the name field takes the cursor',
  );
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: ana }));
  const participationId = 'p'.repeat(22);
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**/api/public/events/${participationId}`, async (route) => {
    await released;
    await route.fulfill({
      json: {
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
      },
    });
  });
  await page.goto(`/vote/${participationId}`);
  const toggle = page.locator('app-account-menu button.account');
  await toggle.click();
  await expect(page.locator('#account-menu')).toBeVisible();

  release();
  await expect(page.getByLabel('Escribe tu nombre para votar')).toBeVisible();
  // A frame after the card's: the field would have taken the cursor by then.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

  await expect(page.locator('#account-menu')).toBeVisible();
  await expect(toggle).toBeFocused();
});

async function openMenu(page: Page, name: string): Promise<Locator> {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name, email: ana.email } }),
  );
  await page.goto('/new');
  await page.locator('app-account-menu button.account').click();
  const menu = page.locator('#account-menu');
  await expect(menu).toBeVisible();
  await settled(page);
  return menu;
}

async function edges(target: Locator): Promise<{ left: number; right: number; width: number }> {
  return target.evaluate((element) => {
    const { left, right, width } = element.getBoundingClientRect();
    return { left, right, width };
  });
}

test('the pencil turns the name into a field in its place: its text starts where the name stood, and nothing else moves', async ({
  page,
}) => {
  const menu = await openMenu(page, 'Ana');
  const tops = (): Promise<number[]> =>
    menu
      .locator('.email-row, .item')
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().top));
  const before = await tops();
  expect(before).toHaveLength(5);
  const wide = (await edges(menu)).width;
  const nameStart = await menu.locator('.name').evaluate((name) => {
    const text = document.createRange();
    text.selectNodeContents(name);
    return text.getBoundingClientRect().left;
  });

  await menu.getByRole('button', { name: 'Cambiar mi nombre' }).click();
  const field = menu.getByLabel('Tu nombre');
  await expect(field).toBeFocused();
  await settled(page);

  expect(await tops()).toEqual(before);
  const { textStart, font } = await field.evaluate((input) => {
    const style = getComputedStyle(input);
    const inset = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    return {
      textStart: input.getBoundingClientRect().left + inset,
      font: parseFloat(style.fontSize),
    };
  });
  expect(Math.abs(textStart - nameStart)).toBeLessThanOrEqual(1);
  // Under it, an iPhone zooms the page in as the field takes the cursor.
  expect(font).toBeGreaterThanOrEqual(16);
  expect((await edges(menu)).width).toBe(wide);

  await field.fill('');
  await menu.getByRole('button', { name: 'Guardar' }).click();
  await expect(menu.getByRole('alert')).toHaveText('Escribe tu nombre.');
  await settled(page);
  expect((await edges(menu)).width).toBe(wide);
});

for (const narrow of [false, true]) {
  test(`a name of 30 wide letters stays on one line, clear of its button, in a menu no wider than its most${narrow ? ', on a 320 px phone' : ''}`, async ({
    page,
  }, testInfo) => {
    test.skip(narrow && testInfo.project.name !== 'layout phone', 'once, as a phone');
    if (narrow) await page.setViewportSize({ width: 320, height: 640 });
    const menu = await openMenu(page, 'W'.repeat(30));
    const expectWithin = async (): Promise<void> => {
      const { left, width } = await edges(menu);
      const most = await menu.evaluate((element) => parseFloat(getComputedStyle(element).maxWidth));
      expect(width).toBeLessThanOrEqual(most);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(await sidewaysOverflow(page)).toBe(0);
    };

    const name = menu.locator('.name');
    const { height, line } = await name.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(element).lineHeight),
    }));
    expect(height).toBeLessThan(line * 1.5);
    const pencil = menu.getByRole('button', { name: 'Cambiar mi nombre' });
    expect((await edges(name)).right).toBeLessThanOrEqual((await edges(pencil)).left);
    await expectWithin();

    await pencil.click();
    const field = menu.getByLabel('Tu nombre');
    await expect(field).toBeFocused();
    const save = menu.getByRole('button', { name: 'Guardar' });
    expect((await edges(field)).right).toBeLessThanOrEqual((await edges(save)).left);
    await expectWithin();
  });
}

for (const account of [null, ana]) {
  test(`the page stays where it is once it is known who is signed in: ${account?.name ?? 'nobody'}`, async ({
    page,
  }) => {
    await page.clock.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
    await page
      .context()
      .addCookies(
        account
          ? [{ name: 'qando.signed_in', value: '1', url: test.info().project.use.baseURL ?? '' }]
          : [],
      );
    let answer = (): void => undefined;
    const asked = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/api/auth/session', async (route) => {
      await asked;
      await route.fulfill({ json: account });
    });
    await page.goto('/new');
    const wizard = page.locator('app-create-page');
    await wizard.getByLabel('¿Qué organizamos?').fill('Cena de verano');
    await wizard.getByRole('button', { name: 'Siguiente', exact: true }).click();
    await wizard.getByRole('button', { name: 'sábado, 20 de junio', exact: true }).click();
    await wizard.getByRole('button', { name: 'Siguiente', exact: true }).click();
    const create = page.locator('app-wizard-finish button[type="submit"]');
    const top = () => create.evaluate((button) => button.getBoundingClientRect().top + scrollY);
    await create.waitFor();
    await settled(page);
    const before = await top();

    answer();
    await page.locator('app-account-corner :is(.account, .sign-in)').waitFor();
    if (account) await page.locator('app-wizard-finish .who .email', { hasText: '@' }).waitFor();
    await settled(page);

    expect(await top()).toBe(before);
  });
}
