import { expect, type Locator, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test } from './fixtures.js';
import { managementHeaders } from './manage.steps.js';
import { expectShared } from './share.steps.js';
import { currentStep } from './step-card.js';
import { votingChoices } from './vote.steps.js';

const { Given, When, Then } = createBdd(test);

/** On the "¡Hecho!" card and on the management page. */
const toOwnVote = (page: Page, name: string): Locator =>
  page.getByRole('main').getByRole('link', { name, exact: true });

Given(
  'the organizer has voted on {string}',
  async ({ request, address, clock, events }, title: string) => {
    const { publicId, managementToken, optionIds } = events.get(title).seeded;
    const answer = await request.put(`/api/events/${publicId}/vote`, {
      headers: managementHeaders(address, clock, managementToken),
      data: { votes: Object.fromEntries(optionIds.map((id) => [id, 'available'])) },
    });
    expect(answer.status()).toBe(200);
  },
);

When('I go to my own vote with {string}', async ({ page }, name: string) => {
  await toOwnVote(page, name).click();
  await expect(page).toHaveURL(({ pathname }) => /^\/manage\/[\w-]+\/vote$/.test(pathname));
});

Then('I see the days at once, every one available', async ({ page }) => {
  await expect(currentStep(page)).toHaveAccessibleName('fechas');
  await expect(
    currentStep(page)
      .getByRole('button', { name: /: Disponible$/ })
      .first(),
  ).toBeVisible();
  await expect(
    currentStep(page).getByRole('button', { name: /: (Preferido|No puedo)$/ }),
  ).toHaveCount(0);
  for (const choice of votingChoices(page)) await expect(choice).toHaveCount(0);
});

Then("I see my own vote's days", async ({ page }) => {
  await expect(currentStep(page)).toHaveAccessibleName('fechas');
});

Then(
  "I see the organizer's thank-you screen, which shares the participation link",
  async ({ page }) => {
    await expect(page.getByRole('heading', { name: '¡Hecho!', exact: true })).toBeVisible();
    // The page is at the event's own address, reached from its management or from its voting link.
    const { origin, pathname } = new URL(page.url());
    const id = pathname.split('/')[2] ?? '';
    await expectShared(page, `${origin}/vote/${id}`, '¡Vota tus preferencias para');
    await expect(page.getByRole('link', { name: 'Editar mi voto', exact: true })).toHaveCount(0);
  },
);

When('I go back to the management of the event', async ({ page }) => {
  await page.getByRole('button', { name: 'Gestionar evento', exact: true }).click();
  await expect(page).toHaveURL(({ pathname }) => /^\/manage\/[\w-]+$/.test(pathname));
});

Then('the management page offers {string}', async ({ page }, name: string) => {
  await expect(page).toHaveURL(({ pathname }) => /^\/manage\/[\w-]+$/.test(pathname));
  await expect(toOwnVote(page, name)).toBeVisible();
});
