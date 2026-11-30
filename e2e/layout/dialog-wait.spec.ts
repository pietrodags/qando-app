// A question's buttons take no tap for a moment once it opens: on a phone, the second tap of a
// double tap on what opened it lands where an answer now is. Seen on the question of "Mis
// eventos"' "+" with an event half made in the wizard; the API is answered here.
import { expect, test } from '@playwright/test';

test('a tap on an answer as the question opens answers nothing; once the wait is over it does', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const draft = {
      step: 1,
      summary: false,
      details: { organizerName: '', title: 'Cena de verano' },
      dates: { singles: [], ranges: [], saved: [], times: {}, timed: false },
      phrase: '',
      month: '2099-07',
      ending: { deadline: null, note: '', anonymous: false, email: '' },
      sent: null,
      code: null,
      proposedName: null,
    };
    // Put once: the page's own changes to it stand.
    if (sessionStorage.getItem('qando.wizardDraft') === null) {
      sessionStorage.setItem('qando.wizardDraft', JSON.stringify({ version: 4, draft }));
    }
  });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
  await page.route('**/api/me/events', (route) => route.fulfill({ json: [] }));
  await page.goto('/my-events');
  await page.getByRole('button', { name: 'Crear un evento' }).click();
  const question = page.getByRole('dialog', { name: 'Tienes un evento a medias' });
  await expect(question).toBeVisible();

  // Pressed where it is at once, as the second tap of a double tap is, without waiting for it.
  const startAnother = question.getByRole('button', { name: 'Empezar otro', exact: true });
  const box = await startAnother.boundingBox();
  if (box === null) throw new Error('"Empezar otro" is not on screen');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // "Empezar otro" would have forgotten the draft at once, in the click itself.
  expect(await page.evaluate(() => sessionStorage.getItem('qando.wizardDraft'))).not.toBeNull();
  await expect(question).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/my-events');

  // Pressed as any button, once it can be: it answers.
  await startAnother.click();
  await expect(page).toHaveURL((url) => url.pathname === '/');
});
