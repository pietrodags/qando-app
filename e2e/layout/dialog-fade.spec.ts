// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { recordWhile } from './card-frames.js';

const participationId = 'p'.repeat(22);
const managed = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [{ id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null }],
  confirmedOption: null,
  voters: 0,
  voterIdentity: 'named',
  organizerVote: null,
  recommendedOptionIds: [],
  participationId,
  resultsId: 'r'.repeat(22),
  emails: [{ type: 'summary', status: 'sent', sentAt: '2026-06-15T10:00:00.000Z' }],
};
const cancelled = { status: 200, json: { title: 'Cena de verano' } };

interface Drawn {
  readonly shown: boolean;
  readonly modal: boolean;
  readonly scrim: number;
  readonly card: number;
}

function sampler(): () => Drawn {
  return () => {
    const dialog = document.querySelector('dialog');
    const card = dialog?.firstElementChild;
    if (!dialog || !card) return { shown: false, modal: false, scrim: 0, card: 0 };
    const shown = dialog.matches(':modal, :popover-open');
    const opacity = (element: Element, pseudo?: string): number =>
      Number(getComputedStyle(element, pseudo).opacity);
    return {
      shown,
      modal: dialog.matches(':modal'),
      scrim: shown ? opacity(dialog, '::backdrop') : 0,
      card: shown ? opacity(dialog) * opacity(card) : 0,
    };
  };
}

async function drawn(page: Page): Promise<Drawn> {
  const sample = await page.evaluateHandle(sampler);
  return sample.evaluate((now) => now());
}

/**
 * Runs `act`, and holds every animation of the page at `share` of its way in the first frame in
 * which a dialog, or what it holds, has one it did not have before `act`. Watched from before
 * `act`.
 */
async function heldAt(page: Page, share: number, act: () => Promise<unknown>): Promise<void> {
  const watch = await page.evaluateHandle((at) => {
    const before = new Set(document.getAnimations());
    const inDialog = (animation: Animation): boolean => {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      return target?.closest('dialog') != null;
    };
    return {
      held: new Promise<void>((resolve) => {
        const look = (): void => {
          const fresh = document.getAnimations().filter((each) => !before.has(each));
          if (!fresh.some(inDialog)) {
            requestAnimationFrame(look);
            return;
          }
          for (const each of document.getAnimations()) {
            each.pause();
            each.currentTime = Number(each.effect?.getComputedTiming().duration) * at;
          }
          resolve();
        };
        requestAnimationFrame(look);
      }),
    };
  }, share);
  await act();
  await watch.evaluate(({ held }) => held);
}

function heldHalfway(page: Page, act: () => Promise<unknown>): Promise<void> {
  return heldAt(page, 0.5, act);
}

async function playOn(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const each of document.getAnimations()) each.play();
  });
}

function expectHalfway(drawnThen: Drawn): void {
  expect(drawnThen.scrim).toBeGreaterThan(0.1);
  expect(drawnThen.scrim).toBeLessThan(0.9);
  expect(drawnThen.card).toBeGreaterThan(0.1);
  expect(drawnThen.card).toBeLessThan(0.9);
}

function opener(page: Page): Locator {
  return page.locator('app-cancel-event button.cancel');
}

function question(page: Page): Locator {
  return page.getByRole('dialog', { name: '¿Cancelar "Cena de verano"?' });
}

/** Asked, the question settled in, its wait over: a tap on its scrim closes it. */
async function asked(page: Page): Promise<void> {
  await opener(page).click();
  await expect(question(page)).toBeVisible();
  await expect.poll(() => drawn(page)).toEqual({ shown: true, modal: true, scrim: 1, card: 1 });
  await expect(page.locator('dialog[data-waiting]')).toHaveCount(0);
}

let answered: Promise<typeof cancelled>;

test.beforeEach(async ({ page }) => {
  answered = Promise.resolve(cancelled);
  await page.route(`**/api/events/${participationId}`, async (route) => {
    const cancelling = route.request().method() === 'DELETE';
    await route.fulfill(cancelling ? await answered : { json: managed });
  });
  await page.goto(`/manage/${participationId}#t=${'T'.repeat(22)}`);
  await expect(opener(page)).toBeVisible();
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('opening, its scrim and its card fade in', async ({ page }) => {
    await heldHalfway(page, () => opener(page).click());

    const halfway = await drawn(page);
    expect(halfway.modal).toBe(true);
    expectHalfway(halfway);

    await playOn(page);
    await expect.poll(() => drawn(page)).toEqual({ shown: true, modal: true, scrim: 1, card: 1 });
  });

  // Whether the page acts on the way it is closed, which then takes the focus from it.
  const ways: readonly (readonly [string, (page: Page) => Promise<unknown>, boolean])[] = [
    ['"Volver"', (page) => question(page).getByRole('button', { name: 'Volver' }).click(), false],
    [
      'its answer',
      (page) => question(page).getByRole('button', { name: 'Cancelar evento' }).click(),
      true,
    ],
    [
      'a tap on its scrim',
      // In its own box: a computer's browser keeps its scrollbars' room on each side of the page,
      // which no scrim covers.
      (page) => question(page).click({ position: { x: 5, y: 5 } }),
      false,
    ],
    ['Escape', (page) => page.keyboard.press('Escape'), false],
  ];

  for (const [way, close, acts] of ways) {
    test(`closed by ${way}, it fades out over a page that is already the person's`, async ({
      page,
    }) => {
      // Never answered: the page stays as it is while the question fades.
      answered = new Promise(() => undefined);
      await asked(page);

      await heldHalfway(page, () => close(page));

      const halfway = await drawn(page);
      expect(halfway).toMatchObject({ shown: true, modal: false });
      expectHalfway(halfway);
      if (!acts) await expect(opener(page)).toBeFocused();
      const cardTapLandsOnPage = await page.evaluate(() => {
        const card = document.querySelector('dialog')?.firstElementChild?.getBoundingClientRect();
        if (!card) return false;
        const x = card.x + card.width / 2;
        const y = card.y + card.height / 2;
        return document.elementFromPoint(x, y)?.closest('dialog') === null;
      });
      expect(cardTapLandsOnPage).toBe(true);
      expect(await drawn(page)).toMatchObject({ shown: true });

      await playOn(page);
      await expect(page.locator('dialog')).toHaveCount(0);
    });
  }

  test('closed as it opens, its scrim fades out from where it had got to', async ({ page }) => {
    await heldHalfway(page, () => opener(page).click());
    const { scrim } = await drawn(page);

    await heldAt(page, 0, () => page.keyboard.press('Escape'));

    const closing = await drawn(page);
    expect(closing).toMatchObject({ shown: true, modal: false });
    expect(closing.scrim).toBeCloseTo(scrim, 1);
  });

  test('taken away by the card that takes the place of its page, it fades out too', async ({
    page,
  }) => {
    let give = (): void => undefined;
    answered = new Promise((resolve) => {
      give = () => {
        resolve(cancelled);
      };
    });
    await opener(page).click();
    await question(page).getByRole('button', { name: 'Cancelar evento' }).click();
    await page.getByRole('button', { name: 'Plazo de votación' }).click();
    // By the keys: a click while the section unfolds may land on what moves under the pointer.
    await page.getByRole('button', { name: 'Cerrar votación' }).press('Enter');
    // By its name: the question answered may still be fading out.
    await expect(
      page.getByRole('dialog', { name: '¿Cerrar la votación de "Cena de verano"?' }),
    ).toBeVisible();
    await expect.poll(() => drawn(page)).toEqual({ shown: true, modal: true, scrim: 1, card: 1 });

    await heldHalfway(page, () => {
      give();
      return Promise.resolve();
    });

    const halfway = await drawn(page);
    expect(halfway).toMatchObject({ shown: true, modal: false });
    expectHalfway(halfway);

    await playOn(page);
    await expect(page.getByRole('heading', { name: 'Evento cancelado' })).toBeFocused();
    await expect(page.locator('dialog')).toHaveCount(0);
  });
});

test.describe("with motion, the account's deletion", () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  async function deletionAsked(page: Page): Promise<Locator> {
    await page.route('**/api/auth/session', (route) =>
      route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
    );
    await page.goto('/new');
    await page
      .getByRole('banner')
      .getByRole('button', { name: /^Cuenta de / })
      .click();
    const menu = page.locator('#account-menu');
    await menu.getByText('ana@example.com', { exact: true }).hover();
    await menu.getByRole('button', { name: 'Eliminar mi cuenta', exact: true }).click();
    const deletion = page.getByRole('dialog', { name: '¿Eliminar tu cuenta?' });
    await expect(deletion).toBeVisible();
    await expect.poll(() => drawn(page)).toEqual({ shown: true, modal: true, scrim: 1, card: 1 });
    await expect(page.locator('dialog[data-waiting]')).toHaveCount(0);
    return deletion;
  }

  test('taken away by its menu as it closes, it fades out too', async ({ page }) => {
    const deletion = await deletionAsked(page);

    await heldHalfway(page, () => deletion.getByRole('button', { name: 'Volver' }).click());

    const halfway = await drawn(page);
    expect(halfway).toMatchObject({ shown: true, modal: false });
    expectHalfway(halfway);

    await playOn(page);
    await expect(page.locator('dialog')).toHaveCount(0);
  });

  test('while the code is checked no Escape closes it, however many, nor moves anything in it', async ({
    page,
  }) => {
    let refuse = (): void => undefined;
    const refused = new Promise<void>((resolve) => {
      refuse = resolve;
    });
    await page.route('**/api/me/deletion-code', (route) =>
      route.fulfill({ json: { sent: true, resendAfterSeconds: 30 } }),
    );
    await page.route('**/api/me/deletion', async (route) => {
      await refused;
      await route.fulfill({
        status: 400,
        json: { error: { code: 'WRONG_CODE', message: 'x', details: [], attemptsLeft: 4 } },
      });
    });
    const deletion = await deletionAsked(page);
    // Back on an Android phone goes to the same `CloseWatcher` as Escape, and leaves the page when
    // none takes it.
    const taken = await page.evaluateHandle(() => {
      const count = { requests: 0 };
      const own = window as Window & { CloseWatcher?: new () => EventTarget };
      const { CloseWatcher } = own;
      if (!CloseWatcher) throw new Error('This browser has no CloseWatcher');
      own.CloseWatcher = class extends CloseWatcher {
        constructor() {
          super();
          this.addEventListener('close', () => (count.requests += 1));
        }
      };
      return count;
    });
    await deletion.getByRole('button', { name: 'Enviar código' }).click();
    const code = deletion.getByLabel('Código');
    await code.fill('482913');
    await expect(deletion.getByText('Eliminando…')).toBeVisible();
    const focused = await page.evaluateHandle(() => document.activeElement);

    const frames = await recordWhile(
      await page.evaluateHandle(sampler),
      async () => {
        for (let press = 0; press < 4; press++) await page.keyboard.press('Escape');
      },
      300,
    );

    const settled = { shown: true, modal: true, scrim: 1, card: 1 };
    expect(frames.filter((frame) => JSON.stringify(frame) !== JSON.stringify(settled))).toEqual([]);
    expect(await focused.evaluate((element) => element === document.activeElement)).toBe(true);
    await expect(code).toHaveValue('482913');
    expect(await taken.evaluate(({ requests }) => requests)).toBe(4);

    refuse();
    await expect(deletion.getByRole('alert')).toContainText('Código incorrecto');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog')).toHaveCount(0);
  });
});

test.describe('with reduced motion', () => {
  test('it opens and closes at once', async ({ page }) => {
    const sample = await page.evaluateHandle(sampler);
    const opening = await recordWhile(sample, () => opener(page).click(), 300);
    const open = opening.filter(({ shown }) => shown);
    expect(open.every(({ scrim, card }) => scrim === 1 && card === 1)).toBe(true);
    expect(opening.at(-1)?.shown).toBe(true);
    await expect(page.locator('dialog[data-waiting]')).toHaveCount(0);

    const closing = await recordWhile(
      sample,
      () => question(page).getByRole('button', { name: 'Volver' }).click(),
      300,
    );
    const afterPress = closing.slice(closing.findIndex(({ modal }) => !modal));
    expect(afterPress.every(({ scrim, card }) => scrim === 0 && card === 0)).toBe(true);
    await expect(page.locator('dialog')).toHaveCount(0);
  });
});
