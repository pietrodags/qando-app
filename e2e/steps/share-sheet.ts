import { type Locator, type Page, expect } from '@playwright/test';

/**
 * "Compartir", the device's share sheet: Chromium has one on some systems and none on others
 * (Linux), and a share block offers it only where there is one.
 */
export async function expectShareSheet(scope: Page | Locator): Promise<void> {
  const page = 'page' in scope ? scope.page() : scope;
  const sheet = await page.evaluate(() => 'share' in navigator);
  await expect(scope.getByRole('button', { name: 'Compartir', exact: true })).toHaveCount(
    sheet ? 1 : 0,
  );
}
