import { type Locator, type Page, expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from './fixtures.js';

const { Given, When, Then } = createBdd(test);

const googleButton = (page: Page): Locator =>
  page.getByRole('main').getByRole('button', { name: 'Continuar con Google', exact: true });

Given(
  'my Google account is {string}, with the name {string}',
  ({ google, mailbox, mySignIn }, email: string, name: string) => {
    google.isOf(name, mailbox.addressOf(email));
    mySignIn.email = email;
  },
);

Given(
  'my Google account is {string}, with the name {string}, of a company',
  ({ google, mailbox, mySignIn }, email: string, name: string) => {
    google.isOf(name, mailbox.addressOf(email), companyOf(email));
    mySignIn.email = email;
  },
);

When('my company changes my email to {string}', ({ google, mailbox, mySignIn }, email: string) => {
  google.isOf('Ana', mailbox.addressOf(email), companyOf(email));
  mySignIn.email = email;
});

function companyOf(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1);
}

Given('the sign-in with Google will fail', ({ google }) => {
  google.willAnswer('fails');
});

Given('I will give up at Google', ({ google }) => {
  google.willAnswer('gives up');
});

/** Goes to Google and waits for the page it sends the browser back to. */
async function continueWithGoogle(page: Page): Promise<void> {
  const back = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/auth/callback/google',
  );
  await googleButton(page).click();
  await back;
  await page.waitForURL(({ pathname }) => !pathname.startsWith('/api/'));
}

When('I press "Continuar con Google"', async ({ page }) => {
  await continueWithGoogle(page);
});

Given('I have signed in with Google', async ({ page }) => {
  await page.goto('/sign-in');
  await continueWithGoogle(page);
  await expect(page).toHaveURL(({ pathname }) => pathname === '/my-events');
});

Given('I have signed out', async ({ context }) => {
  await context.clearCookies();
});

Then('I am told under the button {string}', async ({ page }, notice: string) => {
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(notice);
  await expect(page.getByRole('main').getByRole('alert')).toBeInViewport({ ratio: 1 });
  // What a screen reader says as the page opens.
  await expect(page.locator(':focus')).toHaveText(notice);
});

Then('nothing is said under the button', async ({ page }) => {
  await expect(googleButton(page)).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
});

Given('I browse inside Instagram', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22G86 Instagram 390.0.0.28.85 (iPhone16,2; iOS 18_6; es_ES; es; scale=3.00; 1290x2796)',
    });
  });
});

Then('I am not offered to continue with Google', async ({ page }) => {
  await expect(googleButton(page)).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText('Google');
});
