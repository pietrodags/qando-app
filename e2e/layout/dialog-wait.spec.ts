// A question takes no tap for a moment once it opens, the scrim around its card included: on a
// phone, the second tap of a double tap on what opened it lands where an answer, or the scrim, now
// is. Seen on the question of "Mis eventos"' "+" with an event half made in the wizard, and on the
// phone's modal of a day's times, whose preferred time plays a motion of its own; a swipe on what
// it holds still scrolls it, and what changes inside the question once the wait is over answers at
// once. The API is answered here.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { eventOn, toTimes } from './vote-times-step.js';

/** `count` events of the account. */
function events(count: number) {
  return Array.from({ length: count }, (_, n) => ({
    id: `event${String(n).padStart(2, '0')}`,
    title: `Evento ${String(n + 1)}`,
    state: 'open',
    deadline: '2026-12-01',
    voters: 0,
    createdAt: '2026-11-01T10:00:00.000Z',
  }));
}

/** "Mis eventos" with `count` events and "Cena de verano" half made in the wizard. */
async function halfMade(page: Page, count: number): Promise<void> {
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
  await page.route('**/api/me/events', (route) => route.fulfill({ json: events(count) }));
  await page.goto('/my-events');
}

function kept(page: Page): Promise<string | null> {
  return page.evaluate(() => sessionStorage.getItem('qando.wizardDraft'));
}

async function centre(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (box === null) throw new Error('Not on screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('a tap on an answer as the question opens answers nothing; once the wait is over it does', async ({
  page,
}) => {
  await halfMade(page, 0);
  await page.getByRole('button', { name: 'Crear un evento' }).click();
  const question = page.getByRole('dialog', { name: 'Tienes un evento a medias' });
  await expect(question).toBeVisible();

  // Pressed where it is at once, as the second tap of a double tap is, without waiting for it.
  const startAnother = question.getByRole('button', { name: 'Empezar otro', exact: true });
  const { x, y } = await centre(startAnother);
  await page.mouse.click(x, y);
  // "Empezar otro" would have forgotten the draft at once, in the click itself.
  expect(await kept(page)).not.toBeNull();
  await expect(question).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/my-events');

  // Pressed as any button, once it can be: it answers.
  await startAnother.click();
  await expect(page).toHaveURL((url) => url.pathname === '/');
});

test('a tap on the scrim as the question opens leaves it open; once the wait is over it closes it', async ({
  page,
}) => {
  // A long list: the "+" at the card's foot is under the question's card once it opens.
  await halfMade(page, 12);
  const { x, y } = await centre(page.getByRole('button', { name: 'Crear un evento' }));
  await page.mouse.click(x, y);
  const question = page.getByRole('dialog', { name: 'Tienes un evento a medias' });
  await expect(question).toBeVisible();

  // Tapped again at once where the "+" was, which is now the scrim.
  const card = await question.locator('.card').boundingBox();
  if (card === null) throw new Error('The question has no card');
  expect(y).toBeGreaterThan(card.y + card.height);
  await page.mouse.click(x, y);
  await expect(question).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);

  // Tapped once the wait is over (the dialog fills the screen from its corner): it closes, the
  // draft kept. The scrim is the dialog itself, always there to be hit, so Playwright cannot wait
  // for it as it does for a held button.
  await expect(question).not.toHaveAttribute('data-waiting');
  await question.click({ position: { x, y } });
  await expect(question).toBeHidden();
  expect(await kept(page)).not.toBeNull();
  expect(new URL(page.url()).pathname).toBe('/my-events');
});

// The modal of a day's times opens from a folded column, on a phone, with a finger.
test.describe('the modal of a day with many times', () => {
  test.use({ hasTouch: true });

  /**
   * Saturday 19 December with `count` times every half hour from 08:00 (14: to 14:30), its first
   * time preferred: its column folded.
   */
  async function toFoldedDay(page: Page, count = 14): Promise<void> {
    test.skip((page.viewportSize()?.width ?? 0) >= 650, "The modal of a day is a phone's");
    const options = Array.from({ length: count }, (_, n) => ({
      id: randomUUID(),
      dates: { kind: 'single', date: '2026-12-19' },
      time: {
        kind: 'single',
        at: `${String(8 + Math.floor(n / 2)).padStart(2, '0')}:${n % 2 === 0 ? '00' : '30'}`,
      },
    }));
    await toTimes(page, { ...eventOn([]), options });
    await currentStep(page).locator('button.block').first().focus();
    await page.keyboard.press('Shift+Enter');
    await expect(currentStep(page).locator('button.block').first()).toHaveAccessibleName(
      /: Preferido$/,
    );
  }

  function modalTime(page: Page): Locator {
    return page.getByRole('dialog').locator('button.block').first();
  }

  test('its preferred time, tapped as the modal opens, stays preferred', async ({ page }) => {
    await toFoldedDay(page);
    await currentStep(page).locator('button.expandable').first().tap();
    const { x, y } = await centre(modalTime(page));
    await page.touchscreen.tap(x, y);
    // Read once the modal's wait and its motions are over, the tap long answered if it was.
    const modal = page.getByRole('dialog');
    await expect(modal).not.toHaveAttribute('data-waiting');
    await modal.evaluate((shown) =>
      Promise.all(shown.getAnimations({ subtree: true }).map((motion) => motion.finished)),
    );
    await expect(modalTime(page)).toHaveAccessibleName(/: Preferido$/);
  });

  test('a swipe on its times as the modal opens scrolls them, not the page behind', async ({
    page,
  }) => {
    // 08:00 to 21:30: more than the phone's modal shows at once.
    await toFoldedDay(page, 28);
    // The finger's own gesture, hit where it starts as a phone's is, not an event sent to an
    // element.
    const browser = await page.context().newCDPSession(page);
    await currentStep(page).locator('button.expandable').first().tap();
    const times = page.getByRole('dialog').locator('.blocks');
    const { x, y } = await centre(times);
    const before = await times.evaluate((list) => ({
      scrolled: list.scrollTop,
      room: list.scrollHeight - list.clientHeight,
      page: window.scrollY,
    }));
    // Swiped up at once, to reach the later times: touch by touch, which the browser turns into
    // the gesture the same way on every system (its own synthetic gesture scrolls nothing on
    // Linux).
    await browser.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    for (let moved = 10; moved <= 150; moved += 10) {
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: y - moved }],
      });
    }
    await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    expect(before.room).toBeGreaterThan(150);
    await expect
      .poll(() => times.evaluate((list) => list.scrollTop))
      .toBeGreaterThan(before.scrolled);
    expect(await page.evaluate(() => window.scrollY)).toBe(before.page);
  });

  test('once the wait is over, a quick second tap on a time that stopped being preferred answers', async ({
    page,
  }) => {
    await toFoldedDay(page);
    await currentStep(page).locator('button.expandable').first().tap();
    const time = modalTime(page);
    const { x, y } = await centre(time);
    // The first tap waits for the modal; the second follows it at once.
    await time.tap();
    await page.touchscreen.tap(x, y);
    await expect(time).toHaveAccessibleName(/: No puedo$/);
  });
});
