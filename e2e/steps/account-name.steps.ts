import { type Locator, type Page, expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { expectAccessible } from '../accessibility.js';
import { test } from './fixtures.js';

const { Given, When, Then } = createBdd(test);

/** The menu, opened if it was closed; from the home page when the browser shows none yet. */
export async function openAccountMenu(page: Page): Promise<Locator> {
  if (page.url() === 'about:blank') await page.goto('/');
  const toggle = page.getByRole('banner').getByRole('button', { name: /^Cuenta de / });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  const menu = page.locator('#account-menu');
  await expect(menu).toBeVisible();
  return menu;
}

const pencil = (menu: Locator): Locator =>
  menu.getByRole('button', { name: /^(Cambiar|Añadir) mi nombre$/ });

const nameField = (page: Page): Locator =>
  page.locator('#account-menu').getByLabel('Tu nombre', { exact: true });

export async function expectNameOverEmail(
  place: Locator,
  name: string,
  email: string,
): Promise<void> {
  const [over, under] = [name, email].map((text) => place.getByText(text, { exact: true }));
  if (!over || !under) throw new Error('Nothing to look for');
  await expect(over).toBeVisible();
  await expect(under).toBeVisible();
  const [first, second] = [await over.boundingBox(), await under.boundingBox()];
  if (!first || !second) throw new Error('The name or the email is not drawn');
  expect(first.y + first.height).toBeLessThanOrEqual(second.y);
}

async function changeName(page: Page, name: string): Promise<void> {
  const menu = await openAccountMenu(page);
  // The open menu and its field are states this step leaves, so they are checked here.
  await expectAccessible(page);
  await pencil(menu).click();
  await expect(nameField(page)).toBeFocused();
  await expectAccessible(page);
  await nameField(page).fill(name);
  await menu.getByRole('button', { name: 'Guardar', exact: true }).click();
}

Given(
  'the account {string} has the name {string}',
  async ({ seeder, mailbox }, email: string, name: string) => {
    await seeder.nameAccount(mailbox.addressOf(email), name);
  },
);

Given('my name will not be saved at the first try', async ({ page }) => {
  await page.route(
    '**/api/me',
    (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_ERROR', message: 'Failed for the scenario' } },
      }),
    { times: 1 },
  );
});

When('I open the account menu', async ({ page }) => {
  await openAccountMenu(page);
});

Then(
  'I see the name {string} over the email {string}',
  async ({ page, mailbox }, name: string, email: string) => {
    await expectNameOverEmail(page.locator('#account-menu'), name, mailbox.addressOf(email));
  },
);

When('I change my name to {string} in the account menu', async ({ page }, name: string) => {
  await changeName(page, name);
});

When(
  'I change my name to {string} in another tab',
  async ({ page, context, clock }, name: string) => {
    const other = await context.newPage();
    await clock.follow(other);
    await changeName(other, name);
    await expect(other.locator('#account-menu').getByText(name, { exact: true })).toBeVisible();
    await page.bringToFront();
    // The browser of the tests holds every tab in front, so none is told that it comes back.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
    });
  },
);

async function expectNameInMenu(page: Page, name: string): Promise<void> {
  const menu = await openAccountMenu(page);
  await expect(menu.getByText(name, { exact: true })).toBeVisible();
  await expect(pencil(menu)).toBeVisible();
}

Then('the account menu shows {string}', async ({ page }, name: string) => {
  await expectNameInMenu(page, name);
});

Then('the account menu shows {string}, also after a reload', async ({ page }, name: string) => {
  await expectNameInMenu(page, name);
  await expect(pencil(page.locator('#account-menu'))).toBeFocused();
  await page.reload();
  await expectNameInMenu(page, name);
});

Then('after a reload the account menu shows {string}', async ({ page }, name: string) => {
  await page.reload();
  await expectNameInMenu(page, name);
});

Then('the account menu says what the name lacks', async ({ page }) => {
  const missing = (await nameField(page).inputValue()) === '';
  await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(nameField(page)).toHaveAccessibleDescription(
    missing ? 'Escribe tu nombre.' : 'Tu nombre necesita al menos 2 letras.',
  );
});

Then(
  'the voting page of {string} says {string} to a participant',
  async ({ otherBrowsers, events }, title: string, text: string) => {
    const page = await otherBrowsers.page();
    await page.goto(`/vote/${events.get(title).seeded.publicId}`);
    await expect(page.locator('main')).toContainText(text);
  },
);
