// Where the cursor lands as a page arrives by the header's logo. The header stays through the
// navigation and Chromium leaves the focus on the link pressed, yet the page still takes it: the
// focus is where the person left it to ask for the page. The API is answered here, so this runs
// against any URL.
import { expect, test } from '@playwright/test';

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
