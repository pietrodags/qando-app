import { type APIResponse, type Locator, type Page, type Route, expect } from '@playwright/test';
import { type DataTable, createBdd } from 'playwright-bdd';
import { type OptionRow, reachLastStep } from './create.steps.js';
import { day } from './dates-calendar.js';
import { type MyEvent, type OtherBrowsers, type ScenarioClock, test } from './fixtures.js';
import { pageHeaders } from './sign-in.steps.js';
import { currentStep } from './step-card.js';

const { Given, When, Then } = createBdd(test);

const createButton = (page: Page): Locator =>
  currentStep(page).getByRole('button', { name: 'Crear', exact: true });

const done = (page: Page): Locator => page.getByRole('heading', { name: '¡Hecho!', exact: true });

/** Written without its scheme: "localhost:4200/vote/…". */
const sharedLink = (page: Page): Locator => page.getByText(/^\S+\/vote\/[\w-]+$/);

async function createdId(page: Page): Promise<string> {
  const link = await sharedLink(page).innerText();
  return link.slice(link.lastIndexOf('/') + 1);
}

async function fillWizard(
  wizard: { page: Page; hasTouch: boolean },
  myEvent: MyEvent,
  title: string,
  rows: readonly OptionRow[],
  name?: string,
): Promise<void> {
  myEvent.name = await reachLastStep(wizard, title, rows, name);
  myEvent.title = title;
  myEvent.dates = [...new Set(rows.map((row) => row.dates))];
}

When(
  'I create the event {string} with the dates {string} and {string}',
  async ({ page, hasTouch, myEvent }, title: string, first: string, second: string) => {
    await fillWizard({ page, hasTouch }, myEvent, title, [{ dates: first }, { dates: second }]);
    await createButton(page).click();
  },
);

When(
  'I create the event {string} with the options:',
  async ({ page, hasTouch, myEvent }, title: string, table: DataTable) => {
    const rows = table.hashes().map(({ dates = '', time }) => ({
      dates,
      ...(time && { time }),
    }));
    await fillWizard({ page, hasTouch }, myEvent, title, rows);
    await createButton(page).click();
  },
);

Given('I have chosen the date {string}', async ({ page, hasTouch, myEvent }, date: string) => {
  await fillWizard({ page, hasTouch }, myEvent, 'Cena de verano', [{ dates: date }]);
});

Given(
  'I have left the event {string} half made, with the date {string}',
  async ({ page, hasTouch, myEvent }, title: string, date: string) => {
    await fillWizard({ page, hasTouch }, myEvent, title, [{ dates: date }]);
  },
);

const NOTE_LABEL = 'Añade un comentario, si quieres.';

const noteField = (page: Page): Locator =>
  currentStep(page).getByLabel(NOTE_LABEL, { exact: true });

const noteToggle = (page: Page): Locator =>
  currentStep(page).getByRole('button', { name: NOTE_LABEL, exact: true });

/** Only for a last step whose comment box is still folded. */
export async function writeNote(page: Page, note: string): Promise<void> {
  await noteToggle(page).click();
  await noteField(page).fill(note);
}

Given('I have written the note {string}', async ({ page, myEvent }, note: string) => {
  await writeNote(page, note);
  myEvent.note = note;
});

When('I press "Añade un comentario, si quieres."', async ({ page }) => {
  await noteToggle(page).click();
});

Then('the comment box is folded', async ({ page }) => {
  await expect(noteToggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(noteField(page)).toHaveCount(0);
});

Then('the comment box is unfolded, three rows tall', async ({ page }) => {
  await expect(noteToggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(noteField(page)).toBeVisible();
  const { room, line } = await noteField(page).evaluate((box) => {
    const style = getComputedStyle(box);
    const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return { room: box.clientHeight - padding, line: parseFloat(style.lineHeight) };
  });
  expect(room).toBeCloseTo(3 * line, 0);
});

Then('the cursor is in the comment box', async ({ page }) => {
  await expect(noteField(page)).toBeFocused();
});

const waysOfVoting = (page: Page): Locator =>
  currentStep(page).getByRole('radiogroup', { name: '¿Cómo quieres que voten?', exact: true });

const meaningToggle = (page: Page): Locator =>
  currentStep(page).getByRole('button', { name: 'Qué supone cada opción', exact: true });

Then('the way of voting chosen is {string}', async ({ page }, way: string) => {
  await expect(waysOfVoting(page).getByRole('radio', { checked: true })).toHaveAccessibleName(way);
});

When('I choose that they vote {string}', async ({ page }, way: string) => {
  await waysOfVoting(page).getByRole('radio', { name: way, exact: true }).check();
});

When('I choose the next way of voting with the keyboard', async ({ page }) => {
  await waysOfVoting(page).getByRole('radio', { checked: true }).focus();
  await page.keyboard.press('ArrowRight');
});

When('I press the "i" beside "¿Cómo quieres que voten?"', async ({ page }) => {
  await meaningToggle(page).click();
});

const WHAT_THEY_ASK = [
  'Votan directamente, sin dar ningún dato.',
  'Escriben su nombre y votan.',
  'Escriben su nombre y su email, y lo confirman con un código.',
];

Then('what the way of voting asks is folded', async ({ page }) => {
  await expect(meaningToggle(page)).toHaveAttribute('aria-expanded', 'false');
  for (const asked of WHAT_THEY_ASK) {
    await expect(currentStep(page).getByText(asked, { exact: true })).toHaveCount(0);
  }
});

Then('I read {string} of the way of voting', async ({ page }, asked: string) => {
  await expect(meaningToggle(page)).toHaveAttribute('aria-expanded', 'true');
  for (const sentence of WHAT_THEY_ASK) {
    await expect(currentStep(page).getByText(sentence, { exact: true })).toBeVisible({
      visible: sentence === asked,
    });
  }
  await expect(
    waysOfVoting(page).getByRole('radio', { checked: true }),
  ).toHaveAccessibleDescription(asked);
});

const asks = {
  nothing: { names: 0, emails: 0 },
  'a name': { names: 1, emails: 0 },
  'a name and an email': { names: 1, emails: 1 },
} as const;

/** What the first step of the voting page, open on `page`, asks of a voter. */
export async function expectAsked(page: Page, asked: keyof typeof asks): Promise<void> {
  await expect(
    page.getByRole('button', { name: 'Me adapto a lo que elija la mayoría…' }),
  ).toBeVisible();
  const { names, emails } = asks[asked];
  await expect(page.getByLabel('Escribe tu nombre para votar')).toHaveCount(names);
  await expect(page.getByLabel('Escribe tu email', { exact: true })).toHaveCount(emails);
}

for (const asked of ['nothing', 'a name', 'a name and an email'] as const) {
  Then(
    `the participation link asks for ${asked}`,
    async ({ page, otherBrowsers, baseURL, address, clock }) => {
      const headers = pageHeaders(baseURL, address, clock);
      const participant = await openAsParticipant(await createdId(page), otherBrowsers, headers);
      await expectAsked(participant.page, asked);
    },
  );
}

When('I reload the page', async ({ page, events }) => {
  await (events.openedOn ?? page).reload();
});

Then('I see the "¡Hecho!" step with the participation link', async ({ page, baseURL }) => {
  await expect(done(page)).toBeVisible();
  await expect(currentStep(page)).toHaveCount(0);
  const host = new URL(baseURL ?? '').host;
  await expect(sharedLink(page)).toHaveText(new RegExp(`^${host}/vote/[A-Za-z0-9_-]{22}$`));
  await expect(page.getByRole('link', { name: 'Gestionar evento', exact: true })).toHaveAttribute(
    'href',
    `/manage/${await createdId(page)}`,
  );
});

export interface ServedOption {
  readonly dates:
    | { readonly kind: 'single'; readonly date: string }
    | { readonly kind: 'range'; readonly start: string; readonly end: string };
  readonly time:
    | null
    | { readonly kind: 'single'; readonly at: string }
    | { readonly kind: 'range'; readonly start: string; readonly end: string };
}

export interface ServedEvent {
  readonly title: string;
  readonly deadline: string;
  readonly options: readonly ServedOption[];
}

const shortDays = new Intl.DateTimeFormat('es', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "lun 6 jul". */
function shortDay(date: string): string {
  const parts = shortDays.formatToParts(Date.parse(date));
  const part = (type: string) => parts.find((each) => each.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}`;
}

function optionLabels(options: readonly ServedOption[]): string[] {
  const timed = options.some((option) => option.time !== null);
  return options.map(({ dates, time }) => {
    const days =
      dates.kind === 'single'
        ? shortDay(dates.date)
        : `${shortDay(dates.start)} – ${shortDay(dates.end)}`;
    if (time === null) return timed ? `${days}, sin horario` : days;
    return `${days}, ${time.kind === 'single' ? time.at : `${time.start}–${time.end}`}`;
  });
}

/**
 * `event` is what the API serves that browser: the options a participant votes on, whichever of the
 * page's steps shows each.
 */
export async function openAsParticipant(
  id: string,
  otherBrowsers: OtherBrowsers,
  headers: Record<string, string>,
): Promise<{ page: Page; event: ServedEvent }> {
  const page = await otherBrowsers.page();
  await page.goto(`/vote/${id}`);
  // Asked apart from the page: the body of an answer the page got is gone once the page reloads.
  const answer = await page.request.get(`/api/public/events/${id}`, { headers });
  expect(answer.status()).toBe(200);
  const event = (await answer.json()) as ServedEvent;
  await expect(page.getByRole('heading', { name: event.title, exact: true })).toBeVisible();
  return { page, event };
}

async function expectServedOptions(
  id: string,
  otherBrowsers: OtherBrowsers,
  headers: Record<string, string>,
  table: DataTable,
): Promise<void> {
  const { event } = await openAsParticipant(id, otherBrowsers, headers);
  expect(optionLabels(event.options)).toEqual(table.hashes().map((row) => row.option));
}

Then(
  'the participation link shows the options:',
  async ({ page, otherBrowsers, baseURL, address, clock, events }, table: DataTable) => {
    const headers = pageHeaders(baseURL, address, clock);
    const id =
      events.opened === undefined
        ? await createdId(page)
        : events.get(events.opened).seeded.publicId;
    await expectServedOptions(id, otherBrowsers, headers, table);
  },
);

Then(
  'participants vote on exactly these {int} options, in this order:',
  async ({ page, otherBrowsers, baseURL, address, clock }, count: number, table: DataTable) => {
    expect(table.hashes()).toHaveLength(count);
    const headers = pageHeaders(baseURL, address, clock);
    await expectServedOptions(await createdId(page), otherBrowsers, headers, table);
  },
);

Then(
  'participants vote on {int} options',
  async ({ page, otherBrowsers, baseURL, address, clock }, count: number) => {
    const headers = pageHeaders(baseURL, address, clock);
    const { event } = await openAsParticipant(await createdId(page), otherBrowsers, headers);
    expect(event.options).toHaveLength(count);
  },
);

Then(
  'the event has a management link and a results link, both different from the participation link',
  async ({ page, otherBrowsers, myEvent, baseURL, address, clock }) => {
    const id = await createdId(page);
    // The organizer's browser keeps the management link's token, which "Gestionar evento" uses.
    const token = await page.evaluate(
      (key) => localStorage.getItem(key),
      `qando.managementToken.${id}`,
    );
    if (!token) throw new Error('The browser kept no management token');
    const other = await otherBrowsers.page();
    const headers = pageHeaders(baseURL, address, clock);
    const title = other.getByRole('heading', { name: myEvent.title, exact: true });
    await other.goto(`/manage/${id}#t=${token}`);
    await expect(title).toBeVisible();
    const managed = await other.request.get(`/api/events/${id}`, {
      headers: { ...headers, 'x-management-token': token },
    });
    expect(managed.status()).toBe(200);
    const { resultsId } = (await managed.json()) as { resultsId: string };
    expect(new Set([id, token, resultsId]).size).toBe(3);
    await other.goto(`/results/${resultsId}`);
    await expect(title).toBeVisible();
    const results = await other.request.get(`/api/results/${resultsId}`, { headers });
    expect(results.status()).toBe(200);
  },
);

async function createInWizard(
  {
    page,
    hasTouch,
    myEvent,
    otherBrowsers,
    baseURL,
    address,
    clock,
  }: {
    page: Page;
    hasTouch: boolean;
    myEvent: MyEvent;
    otherBrowsers: OtherBrowsers;
    baseURL: string | undefined;
    address: string;
    clock: ScenarioClock;
  },
  title: string,
  name?: string,
): Promise<void> {
  const rows = [{ dates: '2026-07-06' }, { dates: '2026-07-10' }];
  await fillWizard({ page, hasTouch }, myEvent, title, rows, name);
  await createButton(page).click();
  await expect(done(page)).toBeVisible();
  const headers = pageHeaders(baseURL, address, clock);
  const { event } = await openAsParticipant(await createdId(page), otherBrowsers, headers);
  expect(event.options).toHaveLength(2);
  myEvent.served = event.options;
}

Given(
  'I have created the event {string}',
  async ({ page, hasTouch, myEvent, otherBrowsers, baseURL, address, clock }, title: string) => {
    const wizard = { page, hasTouch, myEvent, otherBrowsers, baseURL, address, clock };
    await createInWizard(wizard, title);
  },
);

Given(
  'I have created the event {string} in the wizard as {string}',
  async (
    { page, hasTouch, myEvent, otherBrowsers, baseURL, address, clock },
    title: string,
    name: string,
  ) => {
    const wizard = { page, hasTouch, myEvent, otherBrowsers, baseURL, address, clock };
    await createInWizard(wizard, title, name);
  },
);

When('the API restarts', async ({ restartedApi }) => {
  await restartedApi.start();
});

Then(
  'the participation link still shows {string} with its options',
  async (
    { page, otherBrowsers, restartedApi, baseURL, address, clock, myEvent },
    title: string,
  ) => {
    const id = await createdId(page);
    const participant = await otherBrowsers.page();
    await restartedApi.serve(participant, pageHeaders(baseURL, address, clock));
    await participant.goto(`/vote/${id}`);
    await expect(participant.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const answer = restartedApi.answered.find(({ path }) => path === `/api/public/events/${id}`);
    expect(answer?.status).toBe(200);
    const event = JSON.parse(answer?.body ?? 'null') as ServedEvent;
    expect(event.title).toBe(title);
    expect(event.options).toEqual(myEvent.served);
  },
);

const deadlineField = (page: Page): Locator =>
  currentStep(page).getByRole('group', {
    name: '¿Hasta cuándo quieres que voten los participantes?',
  });

When('I set the deadline to {string}', async ({ page }, date: string) => {
  const [year = '', month = '', day = ''] = date.split('-');
  const selects = deadlineField(page);
  await selects.getByRole('combobox', { name: 'Año' }).selectOption(year);
  await selects.getByRole('combobox', { name: 'Mes' }).selectOption(String(Number(month)));
  await selects.getByRole('combobox', { name: 'Día' }).selectOption(String(Number(day)));
  await expect(selects.getByRole('combobox', { name: 'Día' })).toHaveValue(String(Number(day)));
  await expect(selects.getByRole('combobox', { name: 'Mes' })).toHaveValue(String(Number(month)));
  await expect(selects.getByRole('combobox', { name: 'Año' })).toHaveValue(year);
});

Then('I see a warning that the deadline is after the first date', async ({ page, myEvent }) => {
  const [first = ''] = myEvent.dates;
  const named = new Intl.DateTimeFormat('es', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
    .format(Date.parse(first))
    .replace(',', '');
  await expect(currentStep(page).getByRole('status')).toHaveText(
    `Ojo: la votación cierra después de la primera fecha, el ${named}.`,
  );
});

Then('I can still create the event', async ({ page, baseURL, address, clock }) => {
  await createButton(page).click();
  await expect(done(page)).toBeVisible();
  // Created with the deadline that warned, not with another one in its place.
  const answer = await page.request.get(`/api/public/events/${await createdId(page)}`, {
    headers: pageHeaders(baseURL, address, clock),
  });
  const event = (await answer.json()) as ServedEvent;
  const [first] = event.options;
  if (first?.dates.kind !== 'single') throw new Error('The event has no first date');
  expect(event.deadline > first.dates.date).toBe(true);
});

Given('the API will fail the next request', async ({ page }) => {
  await page.route(
    '**/api/**',
    (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_ERROR', message: 'Failed for the scenario' } },
      }),
    { times: 1 },
  );
});

/**
 * A page's route runs before the context's, which names the scenario: `naming` does it here.
 */
async function storedBy(route: Route, naming: Record<string, string>): Promise<APIResponse> {
  const response = await route.fetch({ headers: { ...route.request().headers(), ...naming } });
  expect(response.status(), await response.text()).toBe(201);
  return response;
}

Given(
  'the answer to the next "Crear" will be lost once the event is stored',
  async ({ page, baseURL, address, clock }) => {
    await page.route(
      '**/api/events',
      async (route) => {
        await storedBy(route, pageHeaders(baseURL, address, clock));
        await route.abort('failed');
      },
      { times: 1 },
    );
  },
);

When('I press "Crear"', async ({ page }) => {
  await createButton(page).click();
});

When(
  'I press "Crear", and the event is stored but its answer held back',
  async ({ page, baseURL, address, clock, myEvent }) => {
    const stored = new Promise<void>((resolve) => {
      void page.route(
        '**/api/events',
        async (route) => {
          const response = await storedBy(route, pageHeaders(baseURL, address, clock));
          const { participationId } = (await response.json()) as { participationId: string };
          const token = route.request().headers()['x-management-token'];
          if (token === undefined) throw new Error('The event was sent without a management token');
          myEvent.heldBack = {
            id: participationId,
            token,
            answer: () => route.fulfill({ response }),
          };
          resolve();
        },
        { times: 1 },
      );
    });
    await createButton(page).click();
    await stored;
  },
);

When('the answer held back arrives', async ({ page, myEvent }) => {
  if (!myEvent.heldBack) throw new Error('No answer is held back');
  const arrived = page.waitForResponse('**/api/events');
  await myEvent.heldBack.answer();
  const response = await arrived;
  // Now and then Chromium never says that an answer given here has finished, though the page has
  // read it within milliseconds.
  await Promise.race([response.finished(), page.waitForTimeout(1_000)]);
});

Then('this browser keeps no management link of the event created', async ({ page }) => {
  await expect(done(page)).toBeVisible();
  const kept = await page.evaluate(() => Object.keys(localStorage));
  expect(kept.filter((key) => key.startsWith('qando.managementToken.'))).toEqual([]);
});

Then('this browser keeps no way into the event', async ({ page, myEvent }) => {
  if (!myEvent.heldBack) throw new Error('No answer is held back');
  const { id, token } = myEvent.heldBack;
  const path = `/manage/${id}`;
  const kept = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(kept).toContain('qando.wizardDraft');
  expect(kept).not.toContain(token);
  await page.goto(path);
  await expect(page).toHaveURL(
    ({ pathname, searchParams }) =>
      pathname === '/sign-in' && searchParams.get('returnTo') === path,
  );
});

When('I press "Crear otro evento"', async ({ page }) => {
  await page.getByRole('button', { name: 'Crear otro evento', exact: true }).click();
});

When('I press "Reintentar"', async ({ page }) => {
  await currentStep(page).getByRole('button', { name: 'Reintentar', exact: true }).click();
});

Then(
  'the participation link says {string}',
  async ({ page, otherBrowsers, baseURL, address, clock }, text: string) => {
    const headers = pageHeaders(baseURL, address, clock);
    const participant = await openAsParticipant(await createdId(page), otherBrowsers, headers);
    await expect(participant.page.locator('main')).toContainText(text);
  },
);

Then('I own no event', async ({ seeder, mailbox, mySession }) => {
  expect(await seeder.eventsOwnedBy(mailbox.addressOf(mySession.email))).toBe(0);
});

Then('I own exactly one event', async ({ seeder, mailbox, mySession }) => {
  expect(await seeder.eventsOwnedBy(mailbox.addressOf(mySession.email))).toBe(1);
});

Then('I see an error with "Reintentar"', async ({ page }) => {
  await expect(currentStep(page).getByRole('alert')).toHaveText(
    'No se ha podido crear el evento. Inténtalo de nuevo.',
  );
  await expect(
    currentStep(page).getByRole('button', { name: 'Reintentar', exact: true }),
  ).toBeVisible();
});

Then('the wizard still holds everything I entered', async ({ page, myEvent }) => {
  await expect(createButton(page)).toBeEnabled();
  await expect(deadlineField(page).getByRole('combobox', { name: 'Día' })).toBeEnabled();
  if (myEvent.note) await expect(noteField(page)).toHaveValue(myEvent.note);
  else await expect(noteToggle(page)).toHaveAttribute('aria-expanded', 'false');
  if (myEvent.name) {
    await expect(currentStep(page).getByLabel('Tu nombre')).toHaveValue(myEvent.name);
  }
  const back = (step: number): Locator =>
    currentStep(page).getByRole('button', { name: `Volver al paso ${String(step)}`, exact: true });
  await back(2).click();
  for (const date of myEvent.dates) {
    await expect(day(page, date)).toHaveAttribute('aria-pressed', 'true');
  }
  await back(1).click();
  await expect(currentStep(page).getByLabel('¿Qué organizamos?')).toHaveValue(myEvent.title);
});
