// The device's share sheet in a share block: Chromium has one on some systems and none on others
// (Linux), and the block offers it only where there is one.
import { type Locator, type Page, expect } from '@playwright/test';

/** That "Compartir", the device's share sheet, is in `scope` when the browser has one, and only then. */
export async function expectShareSheet(scope: Page | Locator): Promise<void> {
  const page = 'page' in scope ? scope.page() : scope;
  const sheet = await page.evaluate(() => 'share' in navigator);
  await expect(scope.getByRole('button', { name: 'Compartir', exact: true })).toHaveCount(
    sheet ? 1 : 0,
  );
}
