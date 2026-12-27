// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessibility.js';
import { currentStep } from '../steps/step-card.js';
import { expectEveryStopShowsFocus, tabTo } from './focus.js';
import { expectReadable } from './screen-colours.js';

const july6 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-06' }, time: null };
const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };
const participationId = 'p'.repeat(22);

const event = {
  title: 'Cena de verano',
  organizerName: 'Ana',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  anonymous: false,
  voterIdentity: 'named',
  state: 'open',
  options: [july6, july10],
  confirmedOption: null,
};

/** Two ranges that share days, answered by a chip each: below the calendar, or in a modal. */
const overlapping = {
  ...event,
  options: [
    {
      id: randomUUID(),
      dates: { kind: 'range', start: '2026-07-07', end: '2026-07-10' },
      time: null,
    },
    {
      id: randomUUID(),
      dates: { kind: 'range', start: '2026-07-08', end: '2026-07-11' },
      time: null,
    },
  ],
};

/**
 * Thirteen ranges of four days, every one starting a day after the last, and a day with a time at
 * the end of the last: one overlap of fourteen chips, which a phone's modal scrolls through. The
 * mouse over the day's chip shows its time above it.
 */
const manyOverlapping = {
  ...event,
  options: [
    ...Array.from({ length: 13 }, (_, day) => ({
      id: randomUUID(),
      dates: {
        kind: 'range',
        start: `2026-07-${String(7 + day).padStart(2, '0')}`,
        end: `2026-07-${String(10 + day).padStart(2, '0')}`,
      },
      time: null,
    })),
    {
      id: randomUUID(),
      dates: { kind: 'single', date: '2026-07-22' },
      time: { kind: 'single', at: '19:00' },
    },
  ],
};

/** Opens the voting page, answering the API with `shown`; returns the votes it sends. */
async function open(page: Page, shown: object = event): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.route(`**/api/public/events/${participationId}`, (route) =>
    route.fulfill({ json: shown }),
  );
  await page.route(`**/api/public/events/${participationId}/participations`, async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { participationId: randomUUID() } });
  });
  await page.goto(`/vote/${participationId}`);
  await expect(page.getByRole('heading', { name: 'Cena de verano' })).toBeVisible();
  return sent;
}

test('every stop of the voting page shows that it has the focus', async ({ page }) => {
  await open(page);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');

  const first = await expectEveryStopShowsFocus(page);
  expect(first).toEqual(
    expect.arrayContaining([
      'Me adapto a lo que elija la mayoría…',
      'Quiero elegir mis preferencias…',
    ]),
  );

  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await expect(page.getByRole('region', { name: 'paso 2' })).toBeFocused();
  const days = await expectEveryStopShowsFocus(page);
  expect(days).toEqual(
    expect.arrayContaining(['lunes, 6 de julio: Disponible', 'viernes, 10 de julio: Disponible']),
  );

  await page.getByRole('button', { name: 'Confirmar mis días' }).click();
  await expect(page.getByRole('button', { name: 'Confirmar mi voto' })).toBeFocused();
  expect(await expectEveryStopShowsFocus(page)).toEqual(
    expect.arrayContaining(['Volver atrás', 'Confirmar mi voto']),
  );

  await page.getByRole('button', { name: 'Confirmar mi voto' }).click();
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();
  expect(await expectEveryStopShowsFocus(page)).toEqual(expect.arrayContaining(['Editar mi voto']));
});

test('a vote is cast with the keyboard alone', async ({ page }) => {
  const sent = await open(page);

  // From a tablet up the page opens with the focus on the name; on a phone Tab reaches it.
  await tabTo(page, page.getByLabel('Escribe tu nombre para votar'));
  await page.keyboard.type('Luis');
  const choose = page.getByRole('button', { name: 'Quiero elegir mis preferencias…' });
  await tabTo(page, choose);
  await page.keyboard.press('Enter');

  // Enter says whether a day suits; Shift+Enter makes it the preferred one.
  const sixth = page.getByRole('button', { name: /^lunes, 6 de julio:/ });
  const tenth = page.getByRole('button', { name: /^viernes, 10 de julio:/ });
  // The focus goes to the new step, so the first Tab reaches its first day.
  await expect(page.getByRole('region', { name: 'paso 2' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sixth).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sixth).toHaveAccessibleName('lunes, 6 de julio: No puedo');
  await page.keyboard.press('Tab');
  await expect(tenth).toBeFocused();
  await page.keyboard.press('Shift+Enter');
  await expect(tenth).toHaveAccessibleName('viernes, 10 de julio: Preferido');

  const done = page.getByRole('button', { name: 'Confirmar mis días' });
  await tabTo(page, done);
  await page.keyboard.press('Enter');

  // The question takes the focus on its send button; Escape gives it back to "Confirmar mis días".
  const send = page.getByRole('button', { name: 'Confirmar mi voto' });
  await expect(send).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(done).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(send).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeFocused();
  expect(sent).toEqual([
    { name: 'Luis', votes: { [july6.id]: 'unavailable', [july10.id]: 'preferred' } },
  ]);
});

test('the chips of dates that overlap show their focus and pass the checks, in the modal too', async ({
  page,
}) => {
  await open(page, overlapping);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await expect(page.getByRole('region', { name: 'paso 2' })).toBeFocused();

  // From 650 px the chips are below the calendar; on a phone an outlined day opens them in a modal.
  const opener = page.getByRole('button', { name: 'martes, 7 de julio: Fechas que se solapan' });
  if (await opener.isVisible()) {
    await opener.click();
    await expect(page.getByRole('dialog', { name: 'Fechas que se solapan' })).toBeVisible();
  }
  await expectAccessible(page);
  expect(await expectEveryStopShowsFocus(page)).toEqual(
    expect.arrayContaining([
      'Mar 7 – Vie 10, martes, 7 de julio – viernes, 10 de julio: Disponible',
      'Mié 8 – Sáb 11, miércoles, 8 de julio – sábado, 11 de julio: Disponible',
    ]),
  );
});

test('the days of an overlap, painted for a preferred chip under the mouse, read at 4.5:1, its middle days faint', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'layout phone',
    'the chips are below the calendar from 650 px',
  );
  await open(page, overlapping);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await page.getByRole('button', { name: /^Mar 7 – Vie 10, .*: Disponible$/ }).dblclick();
  await expect(page.getByRole('button', { name: /^Mar 7 – Vie 10, .*: Preferido$/ })).toBeVisible();
  const ends = page.locator('.day.outlined.painted.preferred:not(.middle)');
  await expect(ends).toHaveCount(2);
  for (const day of await ends.all()) {
    await expectReadable(page, day);
  }
  const faint = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--q-on-range-middle)';
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  const middles = page.locator('.day.outlined.painted.preferred.middle');
  await expect(middles).toHaveCount(2);
  for (const day of await middles.all()) {
    await expect(day).toHaveCSS('color', faint);
  }
});

test('the months’ pager, on the last month, reads at 4.5:1', async ({ page }) => {
  const months = ['2026-07-06', '2026-09-10', '2026-11-10'].map((date) => ({
    id: randomUUID(),
    dates: { kind: 'single', date },
    time: null,
  }));
  await open(page, { ...event, options: months });
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  const place = currentStep(page).locator('app-step-pager .place');
  await expect(place).toHaveText(/^1 \/ \d+$/);
  const pages = Number((await place.textContent())?.split('/')[1]);
  for (let turned = 1; turned < pages; turned += 1) {
    await currentStep(page).locator('app-step-pager button.arrow').last().click();
  }
  await expect(place).toHaveText(`${String(pages)} / ${String(pages)}`);
  await expectReadable(page, place);
});

test('a chip’s times sit on it in a modal scrolled down to it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'the modal is a phone’s');
  // A small phone's window, its browser's bars shown: the modal scrolls whatever its letters.
  await page.setViewportSize({ width: 375, height: 560 });
  await open(page, manyOverlapping);
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  await page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await page.getByRole('button', { name: 'martes, 7 de julio: Fechas que se solapan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Fechas que se solapan' });
  await expect(dialog).toBeVisible();
  // Down to its last chip.
  const scrolled = await dialog.locator('.sheet').evaluate((sheet) => {
    sheet.scrollTop = sheet.scrollHeight;
    return sheet.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(0);

  const chip = dialog.getByRole('button', { name: /^Mié 22,/ });
  await chip.hover();
  const preview = page.getByRole('tooltip');
  await expect(preview).toBeVisible();

  // Above the chip, its stem reaching the chip's top.
  const gap = await chip.evaluate(
    (element, tip) => element.getBoundingClientRect().top - tip.getBoundingClientRect().bottom,
    await preview.elementHandle(),
  );
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(10);
});

test('the focus stays on "Me adapto…" when the vote cannot be sent', async ({ page }) => {
  await open(page);
  await page.route(`**/api/public/events/${participationId}/participations`, async (route) => {
    // Time for the browser to take the focus off a button that is off.
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.fulfill({ status: 500, json: {} });
  });
  await page.getByLabel('Escribe tu nombre para votar').fill('Luis');
  const quick = page.getByRole('button', { name: 'Me adapto a lo que elija la mayoría…' });

  await quick.press('Enter');

  await expect(page.getByText('No se ha podido enviar tu voto.', { exact: false })).toBeVisible();
  await expect(quick).toBeFocused();
});

/** How a notice is drawn, and how the app's amber box is. */
async function noticeAndAmber(notice: Locator): Promise<[object, object]> {
  return notice.evaluate((element) => {
    const looks = (drawn: Element): object => {
      const { backgroundImage, backgroundColor, color, boxShadow } = getComputedStyle(drawn);
      return { backgroundImage, backgroundColor, color, boxShadow };
    };
    const probe = document.createElement('p');
    probe.style.background = 'var(--q-notice-info-bg)';
    probe.style.color = 'var(--q-on-notice-info)';
    element.after(probe);
    const both: [object, object] = [looks(element), looks(probe)];
    probe.remove();
    return both;
  });
}

for (const [what, state, words] of [
  ['step 1', 'open', 'Ya has votado.'],
  ['the closed card', 'closed', 'Tu voto quedó registrado.'],
] as const) {
  test(`the notice of ${what} is the app’s amber box, not sunken`, async ({ page }) => {
    await page.addInitScript(
      ([key, token]) => {
        localStorage.setItem(key, token);
      },
      [`qando.voteToken.${participationId}`, 'v'.repeat(22)] as const,
    );
    await page.route(`**/api/public/events/${participationId}/participations/mine`, (route) =>
      route.fulfill({ json: { name: 'Luis', votes: { [july6.id]: 'available' } } }),
    );
    await open(page, { ...event, state });

    const notice = page.locator('.notice').filter({ hasText: words });
    await expect(notice).toBeVisible();
    const [drawn, amber] = await noticeAndAmber(notice);

    expect(drawn).toEqual(amber);
  });
}
