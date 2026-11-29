// A column of the wizard's summary opened and closed again with the keyboard faster than its boxes
// and its hours take each other's place, as the browser draws it: the focus lands on what comes,
// never on what still fades out, which is out of reach (a copy of the same part still fading when
// it comes again is taken off the page at once). The wizard sends nothing before its last step, so
// nothing is stored.
import { expect, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';
import { columns, openTimes } from './times-step.js';

// With motion: what leaves stays on the page while it fades.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** What has the focus: its name, and whether it is out of reach or off the page. */
const focus = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return {
      name: active?.getAttribute('aria-label') ?? active?.tagName ?? null,
      inert: active?.closest('[inert]') !== null,
      hidden: active?.closest('[aria-hidden="true"]') !== null,
    };
  });

test('the focus goes to what comes when a column closes and opens again at once', async ({
  page,
}) => {
  await openTimes(page, { running: true });
  await columns(page)
    .first()
    .locator('button.time', { hasText: /^\s*9\s*:/ })
    .focus();
  await page.keyboard.press('Enter');
  await currentStep(page).getByRole('button', { name: 'Siguiente', exact: true }).click();
  await expect(currentStep(page).locator('app-wizard-summary')).toBeVisible();
  await stepsSettled(page);
  const edit = { name: 'Editar sábado, 20 de junio', inert: false, hidden: false };
  const hours = { name: 'sábado, 20 de junio', inert: false, hidden: false };

  await currentStep(page).getByRole('button', { name: edit.name, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => focus(page)).toEqual(hours);

  // Closed while its boxes still fade out, and opened again while its hours do.
  await page.keyboard.press('Escape');
  await expect.poll(() => focus(page)).toEqual(edit);
  await page.keyboard.press('Enter');
  await expect.poll(() => focus(page)).toEqual(hours);
  await page.keyboard.press('Escape');
  await expect.poll(() => focus(page)).toEqual(edit);

  // Still there once what left has faded and gone.
  await expect(currentStep(page).locator('app-hour-column')).toHaveCount(0);
  expect(await focus(page)).toEqual(edit);
});
