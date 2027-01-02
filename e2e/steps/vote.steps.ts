import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { expectAccessible } from '../accessibility.js';
import { apiEnvironment } from '../api-process.js';
import { databaseUrl } from '../database-url.js';
import type { Mailbox } from '../mailbox/mailbox.js';
import { localInstant } from './clock.steps.js';
import {
  type MyVote,
  type ScenarioClock,
  type StoredEvents,
  scenarioHeaders,
  test,
} from './fixtures.js';
import { signInIn, signOutIn } from './sign-in.steps.js';
import { currentStep } from './step-card.js';

const run = promisify(execFile);

const REPOSITORY = new URL('../..', import.meta.url);

const { Given, When, Then } = createBdd(test);

type Answer = 'available' | 'preferred' | 'unavailable';

const ANSWER_NAMES: Record<Answer, string> = {
  available: 'Disponible',
  preferred: 'Preferido',
  unavailable: 'No puedo',
};

/** "lunes, 6 de julio", as the calendar names its days. */
function dayName(isoDate: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(Date.parse(isoDate));
}

function day(page: Page, isoDate: string) {
  return currentStep(page).getByRole('button', { name: new RegExp(`^${dayName(isoDate)}:`) });
}

/** "Mar 7", as a chip shows a day. */
function shortDayName(isoDate: string): string {
  const weekday = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: 'UTC' }).format(
    Date.parse(isoDate),
  );
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${String(Number(isoDate.slice(8)))}`;
}

/**
 * How the calendar names a day (`2026-07-06`), or the chip of a range among options that overlap,
 * what it shows first (`2026-07-07..2026-07-10`: "Mar 7 – Vie 10, martes, 7 de julio – viernes,
 * 10 de julio").
 */
function choiceName(dates: string): string {
  const ends = dates.split('..');
  if (ends.length === 1) return dayName(dates);
  return `${ends.map(shortDayName).join(' – ')}, ${ends.map(dayName).join(' – ')}`;
}

/**
 * Leaves the first step for the calendar, unless the calendar is open, or about to be: a voter's
 * code just typed opens it once the API answers. The organizer's own vote has no first step.
 */
async function openCalendar(page: Page): Promise<void> {
  const choose = currentStep(page).getByRole('button', { name: 'Quiero elegir mis preferencias…' });
  const laterStep = page.getByRole('region', { name: /^(paso [23]|fechas|horarios)$/ });
  await expect(choose.or(laterStep)).toBeVisible();
  if (await choose.isVisible()) await choose.click();
}

/**
 * Marks a day, or the chip of an overlapping range, with a mouse: a click toggles available ↔
 * unavailable, a double-click prefers.
 */
async function mark(page: Page, dates: string, answer: Answer): Promise<void> {
  await openCalendar(page);
  const name = choiceName(dates);
  const target = currentStep(page).getByRole('button', { name: new RegExp(`^${name}:`) });
  const modal = await openOverlaps(page, dates, target);
  if (answer === 'preferred') {
    await target.dblclick();
  } else {
    // A click turns the preferred day available, then toggles: at most two clicks, each one
    // waited for, so the next read sees the answer it left.
    const current = await target.getAttribute('aria-label');
    let state = (Object.keys(ANSWER_NAMES) as Answer[]).find((candidate) =>
      current?.endsWith(`: ${ANSWER_NAMES[candidate]}`),
    );
    while (state !== answer) {
      state = state === 'available' ? 'unavailable' : 'available';
      await target.click();
      await expect(target).toHaveAccessibleName(`${name}: ${ANSWER_NAMES[state]}`);
    }
  }
  await expect(target).toHaveAccessibleName(`${name}: ${ANSWER_NAMES[answer]}`);
  if (modal) {
    // The modal closes within this step, so it is checked here, while it is open.
    await expectAccessible(page);
    await modal.getByRole('button', { name: 'Listo' }).click();
    await expect(modal).toBeHidden();
  }
}

/**
 * On a phone the chips of overlapping ranges are in a modal, which a tap on a day of the overlap
 * opens: opens it when the chip is not on screen, and answers the modal (or null on a wider
 * screen, where the chips are under the calendar).
 */
async function openOverlaps(page: Page, dates: string, chip: Locator): Promise<Locator | null> {
  if (!dates.includes('..')) return null;
  const [start = ''] = dates.split('..');
  const opener = currentStep(page).getByRole('button', {
    name: `${dayName(start)}: Fechas que se solapan`,
  });
  await expect(chip.or(opener).first()).toBeVisible();
  if (await chip.isVisible()) return null;
  await opener.click();
  const modal = page.getByRole('dialog', { name: 'Fechas que se solapan' });
  await expect(chip).toBeVisible();
  return modal;
}

export function votingChoices(page: Page) {
  return [
    page.getByRole('button', { name: 'Me adapto a lo que elija la mayoría…' }),
    page.getByRole('button', { name: 'Quiero elegir mis preferencias…' }),
  ];
}

function nameField(page: Page) {
  return page.getByLabel('Escribe tu nombre para votar');
}

function emailField(page: Page) {
  return page.getByLabel('Escribe tu email', { exact: true });
}

async function typeName(page: Page, name: string): Promise<void> {
  await nameField(page).fill(name);
}

/** `address` is the scenario's own (`mailbox.addressOf`). */
async function openWithEmail(
  page: Page,
  publicId: string,
  name: string,
  address: string,
): Promise<void> {
  await page.goto(`/vote/${publicId}`);
  await typeName(page, name);
  await emailField(page).fill(address);
}

async function pressAndTypeCode(
  page: Page,
  mailbox: Mailbox,
  choice: string,
  email: string,
): Promise<void> {
  const sentBefore = (await mailbox.codesSentTo(email)).length;
  await currentStep(page).getByRole('button', { name: choice, exact: true }).click();
  const field = currentStep(page).getByLabel('Código', { exact: true });
  await expect(field).toBeVisible();
  // The code's last digit leaves this state, so it is checked here.
  await expectAccessible(page);
  await expect.poll(() => mailbox.codesSentTo(email)).toHaveLength(sentBefore + 1);
  await field.fill((await mailbox.codesSentTo(email)).at(-1) ?? '');
}

When(
  'I open the participation link and type the name {string}',
  async ({ page, events }, name: string) => {
    await page.goto(`/vote/${events.latest.publicId}`);
    await typeName(page, name);
  },
);

When(
  'I open the participation link and type the name {string} and the email {string}',
  async ({ page, events, mailbox }, name: string, email: string) => {
    await openWithEmail(page, events.latest.publicId, name, mailbox.addressOf(email));
  },
);

When(
  /^I press "(Me adapto a lo que elija la mayoría…|Quiero elegir mis preferencias…)"$/,
  async ({ page }, name: string) => {
    const choice = currentStep(page).getByRole('button', { name, exact: true });
    await choice.click();
    // The next step may read the votes stored, which only says something once the page has gone on.
    await expect(choice).toBeHidden();
  },
);

When('I type the name {string}', async ({ page }, name: string) => {
  await typeName(page, name);
});

When(
  'I type the name {string} and the email {string}',
  async ({ page, mailbox }, name: string, email: string) => {
    await typeName(page, name);
    await emailField(page).fill(mailbox.addressOf(email));
  },
);

When('I press "Cerrar sesión" under the email I would vote with', async ({ page }) => {
  await currentStep(page).getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
});

Then('the voting choices are disabled', async ({ page }) => {
  for (const choice of votingChoices(page)) await expect(choice).toBeDisabled();
});

Then('the voting choices are enabled', async ({ page }) => {
  for (const choice of votingChoices(page)) await expect(choice).toBeEnabled();
});

When('I mark {string} as preferred', async ({ page }, date: string) => {
  await mark(page, date, 'preferred');
});

When(
  'I mark {string} as available, {string} as preferred and {string} as unavailable',
  async ({ page }, available: string, preferred: string, unavailable: string) => {
    await mark(page, available, 'available');
    await mark(page, preferred, 'preferred');
    await mark(page, unavailable, 'unavailable');
  },
);

When(
  'I mark {string} as preferred and {string} as unavailable',
  async ({ page }, preferred: string, unavailable: string) => {
    await mark(page, preferred, 'preferred');
    await mark(page, unavailable, 'unavailable');
  },
);

Then(
  'the results of {string} show {string} preferring the first range and not available on the second',
  async ({ events }, title: string, name: string) => {
    expect(await events.votesOf(title)).toEqual([{ name, states: ['preferred', 'unavailable'] }]);
  },
);

/** From the last step, after its check: the overlay that sends the vote. */
function sendButton(page: Page) {
  return currentStep(page).getByRole('button', { name: 'Confirmar mi voto' });
}

/** Opens the question before sending, and checks it: the steps that open it also answer it. */
async function openConfirmation(page: Page, done = 'Confirmar mis días'): Promise<void> {
  await currentStep(page).getByRole('button', { name: done }).click();
  await expect(sendButton(page)).toBeVisible();
  await expectAccessible(page);
}

When('I confirm my vote', async ({ page }) => {
  await openConfirmation(page);
  await sendButton(page).click();
});

async function readyToSend(page: Page, publicId: string): Promise<void> {
  await page.goto(`/vote/${publicId}`);
  await typeName(page, 'Luis');
  await currentStep(page).getByRole('button', { name: 'Quiero elegir mis preferencias…' }).click();
  await openConfirmation(page);
}

When('I confirm my vote twice in a row', async ({ page, events }) => {
  await readyToSend(page, events.latest.publicId);
  await sendButton(page).dblclick();
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
});

When(
  'I confirm my vote in two tabs of the same browser at once',
  async ({ page, context, clock, events }) => {
    const other = await context.newPage();
    await clock.follow(other);
    const tabs = [page, other];
    for (const tab of tabs) await readyToSend(tab, events.latest.publicId);

    await Promise.all(tabs.map((tab) => sendButton(tab).click()));

    for (const tab of tabs) {
      await expect(tab.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
    }
  },
);

Then(
  'I see the thank-you screen with a private {string} link',
  async ({ page, events }, name: string) => {
    await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
    const link = page.getByRole('link', { name });
    await expect(link).toHaveAttribute(
      'href',
      new RegExp(`/vote/${events.latest.publicId}/my-vote#t=[A-Za-z0-9_-]{22,64}$`),
    );
  },
);

Then('I see the thank-you screen without a private link', async ({ page }) => {
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar mi voto' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Copiar enlace' })).toHaveCount(0);
});

Then(
  'the results of {string} show {string} available on 6 and 10 July, preferring 10 July',
  async ({ events }, title: string, name: string) => {
    // The event's options are 6, 10 and 11 July (Background).
    expect(await events.votesOf(title)).toEqual([
      { name, states: ['available', 'preferred', 'unavailable'] },
    ]);
  },
);

Then('the results count {int} voter(s)', async ({ events }, count: number) => {
  expect(await events.votesOf(events.latest.title)).toHaveLength(count);
});

Then(
  'only {string} is preferred and {string} is available',
  async ({ page }, preferred: string, available: string) => {
    await expect(day(page, preferred)).toHaveAccessibleName(`${dayName(preferred)}: Preferido`);
    await expect(day(page, available)).toHaveAccessibleName(`${dayName(available)}: Disponible`);
    await expect(currentStep(page).getByRole('button', { name: /: Preferido$/ })).toHaveCount(1);
  },
);

Then(
  '{string} is still preferred and {string} unavailable',
  async ({ page }, preferred: string, unavailable: string) => {
    await expect(day(page, preferred)).toHaveAccessibleName(`${dayName(preferred)}: Preferido`);
    await expect(day(page, unavailable)).toHaveAccessibleName(`${dayName(unavailable)}: No puedo`);
  },
);

function optionDates(events: StoredEvents, title = events.latest.title): string[] {
  const { seed } = events.get(title);
  return seed.options.map((option) => (typeof option === 'string' ? option : option.date));
}

/** That day available and the others unavailable: answers a new vote would not start from. */
function onlyAvailable(events: StoredEvents, date: string): Record<string, Answer> {
  return Object.fromEntries(
    optionDates(events).map((option): [string, Answer] => [
      option,
      option === date ? 'available' : 'unavailable',
    ]),
  );
}

/** From the first step, its fields filled, or from the calendar. */
async function sendAnswers(
  page: Page,
  myVote: MyVote,
  name: string,
  answers: Record<string, Answer>,
): Promise<void> {
  for (const [date, answer] of Object.entries(answers)) await mark(page, date, answer);
  await openConfirmation(page);
  await sendButton(page).click();
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
  Object.assign(myVote, { name, answers, page });
}

async function vote(
  page: Page,
  events: StoredEvents,
  myVote: MyVote,
  name: string,
  answers: Record<string, Answer>,
): Promise<void> {
  await page.goto(`/vote/${events.latest.publicId}`);
  await typeName(page, name);
  await sendAnswers(page, myVote, name, answers);
  const link = page.getByRole('link', { name: 'Editar mi voto' });
  myVote.link = (await link.getAttribute('href')) ?? '';
}

Given(
  'I have voted as {string} with {string} available',
  async ({ page, events, myVote }, name: string, date: string) => {
    await vote(page, events, myVote, name, onlyAvailable(events, date));
  },
);

Given(
  'I have voted as {string} with the email {string} and {string} available',
  async ({ page, events, mailbox, myVote }, name: string, email: string, date: string) => {
    await openWithEmail(page, events.latest.publicId, name, mailbox.addressOf(email));
    await pressAndTypeCode(page, mailbox, 'Quiero elegir mis preferencias…', email);
    await sendAnswers(page, myVote, name, onlyAvailable(events, date));
  },
);

Given(
  'I have voted signed in with {string} available',
  async ({ page, events, myVote }, date: string) => {
    await page.goto(`/vote/${events.latest.publicId}`);
    await sendAnswers(page, myVote, 'Ana', onlyAvailable(events, date));
  },
);

When(
  'I sign in as {string} in another browser and open the participation link there',
  async ({ otherBrowsers, events, clock, mailbox, myVote }, email: string) => {
    // An email is sent a new code only 30 seconds after its last one, whatever the browser.
    await clock.advance(30_000);
    const page = await otherBrowsers.page();
    await signInIn(page, mailbox, email);
    await page.goto(`/vote/${events.latest.publicId}`);
    myVote.page = page;
  },
);

When(/^I sign out from the account menu(?: of the first browser)?$/, async ({ page }) => {
  await signOutIn(page);
});

Given('I have voted as {string}', async ({ page, events, myVote }, name: string) => {
  // The answers of the first scenario: one of each, none the answer a new vote starts from alone.
  const answers: Answer[] = ['available', 'preferred', 'unavailable'];
  const dates = optionDates(events);
  await vote(
    page,
    events,
    myVote,
    name,
    Object.fromEntries(dates.map((date, index) => [date, answers[index] ?? 'available'])),
  );
});

When('I open the participation link again in the same browser', async ({ events, myVote }) => {
  await myVote.page.goto(`/vote/${events.latest.publicId}`);
});

When(
  'I open my {string} link in another browser',
  async ({ otherBrowsers, myVote }, name: string) => {
    expect(name).toBe('Editar mi voto');
    const page = await otherBrowsers.page();
    await page.goto(myVote.link);
    myVote.page = page;
  },
);

const MY_VOTE = '**/participations/mine';

When(
  'I open my "Editar mi voto" link in another browser that cannot read my vote',
  async ({ otherBrowsers, myVote }) => {
    const page = await otherBrowsers.page();
    await page.route(MY_VOTE, (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_ERROR', message: 'Failed for the scenario' } },
      }),
    );
    await page.goto(myVote.link);
    myVote.page = page;
  },
);

When('I load that page again', async ({ myVote }) => {
  await myVote.page.reload();
});

When('my vote can be read there and I press "Reintentar"', async ({ myVote }) => {
  await myVote.page.unroute(MY_VOTE);
  await myVote.page.getByRole('button', { name: 'Reintentar', exact: true }).click();
});

When(
  'I open the participation link in another browser with the name {string} and the email {string}',
  async ({ otherBrowsers, events, mailbox, myVote }, name: string, email: string) => {
    const page = await otherBrowsers.page();
    await openWithEmail(page, events.latest.publicId, name, mailbox.addressOf(email));
    myVote.page = page;
  },
);

When(
  'I press "Me adapto a lo que elija la mayoría…" there and type the code emailed to {string}',
  async ({ clock, mailbox, myVote }, email: string) => {
    // An email is sent a new code only 30 seconds after its last one, whatever the browser.
    await clock.advance(30_000);
    const choice = 'Me adapto a lo que elija la mayoría…';
    await pressAndTypeCode(myVote.page, mailbox, choice, email);
  },
);

When(
  'I press "Votar con otro email" and type the name {string} and the email {string}',
  async ({ mailbox, myVote }, name: string, email: string) => {
    const page = myVote.page;
    await currentStep(page)
      .getByRole('button', { name: 'Votar con otro email', exact: true })
      .click();
    await expect(nameField(page)).toHaveValue('');
    await expect(emailField(page)).toHaveValue('');
    await typeName(page, name);
    await emailField(page).fill(mailbox.addressOf(email));
  },
);

async function deletedOnRequest(...named: string[]): Promise<string> {
  const { stdout } = await run(
    'npm',
    ['run', '-s', 'db:delete-participant', '--workspace', '@qando/api', '--', ...named, '--yes'],
    {
      cwd: REPOSITORY,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl(),
        BETTER_AUTH_SECRET: apiEnvironment.BETTER_AUTH_SECRET,
      },
    },
  );
  return stdout;
}

When('my vote is deleted on request with my {string} link', async ({ myVote }, name: string) => {
  expect(name).toBe('Editar mi voto');
  // The whole link, as the participant would paste it into their email.
  const link = new URL(myVote.link, myVote.page.url()).href;
  expect(await deletedOnRequest(link)).toContain(`Deleted the vote of "${myVote.name}"`);
});

When(
  'the vote of {string}, its organizer, is deleted on request with the participation link',
  async ({ events }, email: string) => {
    const link = `https://qando.app/vote/${events.latest.publicId}`;
    expect(await deletedOnRequest(link, `--email=${email}`)).toContain(
      'Deleted the vote of its organizer',
    );
  },
);

Then('I see no previous vote', async ({ myVote }) => {
  const page = myVote.page;
  await expect(nameField(page)).toHaveValue('');
  await expect(page.getByText('Ya has votado.')).toHaveCount(0);
});

Then('that browser says {string}', async ({ myVote }, text: string) => {
  await expect(myVote.page.getByText(text, { exact: true })).toBeVisible();
});

Then('that browser offers only to try again', async ({ myVote }) => {
  const main = myVote.page.getByRole('main');
  await expect(main.getByRole('alert')).toHaveText('No se ha podido cargar');
  await expect(main.getByRole('button')).toHaveText(['Reintentar']);
  await expect(main.getByRole('textbox')).toHaveCount(0);
});

Then('I see {string} with the name {string}', async ({ myVote }, notice: string, name: string) => {
  const page = myVote.page;
  await expectTexts(page, [notice]);
  await expect(nameField(page)).toHaveValue(name);
});

Then('I am not asked for an email', async ({ myVote }) => {
  await expect(emailField(myVote.page)).toHaveCount(0);
});

Then(
  'the name {string} and the email {string} are already there',
  async ({ page, mailbox }, name: string, email: string) => {
    const step = currentStep(page);
    await expect(nameField(page)).toHaveValue(name);
    await expect(step.getByText(mailbox.addressOf(email), { exact: true })).toBeVisible();
    await expect(step.getByRole('button', { name: 'Cerrar sesión', exact: true })).toBeVisible();
    await expect(emailField(page)).toHaveCount(0);
  },
);

Then('I am asked for a name and an email to vote', async ({ page }) => {
  await expect(emailField(page)).toHaveValue('');
  await expect(nameField(page)).toHaveValue('');
  await expect(currentStep(page).getByText('Ya has votado')).toHaveCount(0);
});

Then('the cursor is in the name to vote with', async ({ page }) => {
  await expect(nameField(page)).toBeFocused();
});

Then('the header shows that nobody is signed in', async ({ page }) => {
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Entrar', exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: /^Cuenta de / })).toHaveCount(0);
});

When('I go on to choose my preferences', async ({ myVote }) => {
  await openCalendar(myVote.page);
  await expect(currentStep(myVote.page)).toHaveAccessibleName('paso 2');
});

Then('I see my previous answers', async ({ myVote }) => {
  const page = myVote.page;
  // The step before may have gone on to the calendar, which shows neither notice nor name.
  if ((await currentStep(page).getAttribute('aria-label')) === 'paso 1') {
    await expect(page.getByText('Ya has votado.')).toBeVisible();
    await expect(nameField(page)).toHaveValue(myVote.name);
    await openCalendar(page);
  }
  for (const [date, answer] of Object.entries(myVote.answers)) {
    await expect(day(page, date)).toHaveAccessibleName(
      `${dayName(date)}: ${ANSWER_NAMES[answer as Answer]}`,
    );
  }
});

When('I mark {string} as unavailable and confirm', async ({ myVote }, date: string) => {
  const page = myVote.page;
  await mark(page, date, 'unavailable');
  await openConfirmation(page);
  await sendButton(page).click();
  await expect(page.getByText('Tu voto ha sido actualizado correctamente.')).toBeVisible();
});

Then(
  'the results count 1 voter and {string} is unavailable on 6 July',
  async ({ events }, name: string) => {
    const votes = await events.votesOf(events.latest.title);
    expect(votes).toHaveLength(1);
    // 6 July is the event's first option (Background).
    expect(votes[0]?.name).toBe(name);
    expect(votes[0]?.states[0]).toBe('unavailable');
  },
);

/**
 * How a time block names its time: the feature's "19:30 a 21:00" is read out "19:30–21:00", the
 * times together as the block shows them.
 */
function timeName(time: string): string {
  return time.replace(' a ', '–');
}

/** A time block of step 3: "lunes, 6 de julio, 19:30–21:00: Disponible". */
function timeBlock(page: Page, isoDate: string, time: string) {
  return currentStep(page).getByRole('button', {
    name: new RegExp(`^${dayName(isoDate)}, ${timeName(time)}:`),
  });
}

When(
  'I mark the day {string} as unavailable and go on to the times',
  async ({ page }, date: string) => {
    await mark(page, date, 'unavailable');
    await currentStep(page).getByRole('button', { name: 'Elegir las horas' }).click();
  },
);

Then('I see only the times of {string}', async ({ page }, date: string) => {
  await expect(currentStep(page)).toHaveAccessibleName('paso 3');
  const blocks = currentStep(page).getByRole('button', {
    name: /: (Disponible|Preferido|No puedo)$/,
  });
  await expect(blocks.first()).toBeVisible();
  for (const block of await blocks.all()) {
    await expect(block).toHaveAccessibleName(new RegExp(`^${dayName(date)}, `));
  }
});

When('I mark {string} on {string} as preferred', async ({ page }, time: string, date: string) => {
  const block = timeBlock(page, date, time);
  await block.dblclick();
  await expect(block).toHaveAccessibleName(`${dayName(date)}, ${timeName(time)}: Preferido`);
});

When('I confirm my times and send my vote', async ({ page }) => {
  await openConfirmation(page, 'Confirmar mis horas');
  await sendButton(page).click();
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
});

Then(
  'the results of {string} show {string} available at 18:00 on 6 July, preferring 19:30 to 21:00 and not on 8 July',
  async ({ events }, title: string, name: string) => {
    // The event's options are 6 July 18:00, 6 July 19:30–21:00 and 8 July 18:00 (scenario).
    expect(await events.votesOf(title)).toEqual([
      { name, states: ['available', 'preferred', 'unavailable'] },
    ]);
  },
);

When('I open the participation link', async ({ page, events }) => {
  await page.goto(`/vote/${events.latest.publicId}`);
});

When('I open a participation link of an event that does not exist', async ({ page }) => {
  // The shape of a participation ID, which no stored event has.
  await page.goto(`/vote/${'x'.repeat(22)}`);
});

Given(
  'I have opened the participation link on {string} at {word}',
  async ({ page, events, clock }, date: string, time: string) => {
    await clock.set(localInstant(date, time, 'Europe/Madrid'));
    await readyToSend(page, events.latest.publicId);
  },
);

When(
  'I confirm my vote at {word} on {string}',
  async ({ page, clock }, time: string, date: string) => {
    await clock.set(localInstant(date, time, 'Europe/Madrid'));
    await sendButton(page).click();
  },
);

/** "Luis" has answered the days of the event and is about to send them. */
Given(
  'a participant has opened the participation link of {string}',
  async ({ page, events }, title: string) => {
    await readyToSend(page, events.get(title).seeded.publicId);
  },
);

When('the participant confirms their vote', async ({ page }) => {
  await sendButton(page).click();
});

Then(
  'the voting page shows the new options with {string}',
  async ({ page, request, events, address }, notice: string) => {
    await expect(page.getByRole('alert').filter({ hasText: notice })).toBeVisible();
    const { title, publicId } = events.latest;
    const answer = await request.get(`/api/public/events/${publicId}`, {
      headers: { 'x-forwarded-for': address },
    });
    const { options } = (await answer.json()) as { options: { dates: { date: string } }[] };
    // Every option is new: each one available again.
    for (const { dates } of options) {
      await expect(day(page, dates.date)).toHaveAccessibleName(/: Disponible$/);
    }
    for (const option of events.get(title).seed.options) {
      await expect(day(page, typeof option === 'string' ? option : option.date)).toHaveCount(0);
    }
    await expectAccessible(page);
  },
);

Given(
  'only {string}, {string} and {string} can vote, each with a link of their own',
  async ({ events }, first: string, second: string, third: string) => {
    await events.listVoters([first, second, third]);
  },
);

When('I open the link of {string}', async ({ page, events }, name: string) => {
  await page.goto(events.ownLink(name));
});

When('I open the link of {string} copied in part', async ({ page, events }, name: string) => {
  await page.goto(events.ownLink(name).slice(0, -5));
});

When(
  'I open the link of {string} in another browser',
  async ({ otherBrowsers, events, myVote }, name: string) => {
    const page = await otherBrowsers.page();
    await page.goto(events.ownLink(name));
    myVote.page = page;
  },
);

Given(
  'I have voted with the link of {string} and {string} available',
  async ({ page, events, myVote }, name: string, date: string) => {
    await page.goto(events.ownLink(name));
    await sendAnswers(page, myVote, name, onlyAvailable(events, date));
  },
);

Then('I vote as {string}, whose name I cannot change', async ({ myVote }, name: string) => {
  const step = currentStep(myVote.page);
  await expect(step.getByText(new RegExp(`^\\s*Votas como\\s+${name}\\s*$`))).toBeVisible();
  await expect(step.getByText('Este enlace es solo tuyo: no lo reenvíes.')).toBeVisible();
  await expect(nameField(myVote.page)).toHaveCount(0);
});

Then(
  'I see the thank-you screen, which sends me to my own link to change my vote',
  async ({ page }) => {
    await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
    await expect(page.getByText(/^\s*Abre otra vez tu enlace/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar mi voto' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copiar enlace' })).toHaveCount(0);
  },
);

Then('the vote is not stored', async ({ events }) => {
  expect(await events.votesOf(events.latest.title)).toHaveLength(0);
});

export async function expectNoVoting(page: Page): Promise<void> {
  for (const choice of votingChoices(page)) await expect(choice).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /: (Disponible|Preferido|No puedo)$/ }),
  ).toHaveCount(0);
  await expect(sendButton(page)).toHaveCount(0);
}

async function expectTexts(page: Page, texts: readonly string[]): Promise<void> {
  for (const text of texts) await expect(page.getByText(text, { exact: true })).toBeVisible();
}

Then('I see {string} and no options to vote', async ({ page }, heading: string) => {
  await expectTexts(page, [heading]);
  await expectNoVoting(page);
});

Then('I see {string} and {string}', async ({ myVote }, first: string, second: string) => {
  // The page the scenario voted from, or the first page when it did not vote.
  await expectTexts(myVote.page, [first, second]);
});

Then(
  'I see {string} and {string} without any counts',
  async ({ page }, first: string, second: string) => {
    await expectTexts(page, [first, second]);
    await expect(page.locator('main')).not.toContainText(/\d+\s*(votos?|personas?|participantes?)/);
  },
);

Then('I cannot vote', async ({ page }) => {
  await expectNoVoting(page);
});

Then('I am not offered to try again', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
});

Then('the voting page says {string}', async ({ page, events }, text: string) => {
  await page.goto(`/vote/${events.latest.publicId}`);
  await expectTexts(page, [text]);
  await expectNoVoting(page);
});

Then('the voting page lets participants vote again', async ({ page, events }) => {
  await readyToSend(page, events.latest.publicId);
  await sendButton(page).click();
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
  expect(await events.votesOf(events.latest.title)).toHaveLength(1);
});

When('I vote on it', async ({ page, events, myVote }) => {
  await page.goto(`/vote/${events.latest.publicId}`);
  const choose = currentStep(page).getByRole('button', { name: 'Quiero elegir mis preferencias…' });
  // The first step is on screen (its choices enabled without a name) before the name field is
  // looked for, so a field still loading is not taken for one that is absent.
  await expect(choose).toBeEnabled();
  myVote.askedForName = (await nameField(page).count()) > 0;
  await choose.click();
  await openConfirmation(page);
  await sendButton(page).click();
  await expect(page.getByRole('heading', { name: '¡Hecho!' })).toBeVisible();
});

Then('I was not asked for a name', ({ myVote }) => {
  expect(myVote.askedForName).toBe(false);
});

Then('the API stores no name for my vote', async ({ events }) => {
  // The event's only option, available by default; a stored name would show as `name`.
  expect(await events.votesOf(events.latest.title)).toEqual([{ states: ['available'] }]);
});

async function brokenVotes(events: StoredEvents, problem: string): Promise<Record<string, string>> {
  const [first = '', second = '', third = ''] = events.get('Cena de verano').seeded.optionIds;
  const valid = { [first]: 'available', [second]: 'preferred', [third]: 'unavailable' };
  switch (problem) {
    case 'an option from another event': {
      const other = await events.store({
        title: 'Otro evento',
        options: ['2026-07-20'],
        deadline: '2026-07-01',
      });
      return { ...valid, [other.optionIds[0] ?? '']: 'available' };
    }
    case 'an option of the event missing':
      return { [first]: 'available', [second]: 'preferred' };
    case 'an unknown state':
      return { ...valid, [third]: 'maybe' };
    case 'two preferred options':
      return { ...valid, [first]: 'preferred' };
    default:
      throw new Error(`No vote breaks the rule "${problem}"`);
  }
}

/** A vote sent to the API as the participation page sends it, with a new vote token. */
interface ApiVote {
  readonly publicId: string;
  readonly name: string;
  /** Each answer, by option ID. */
  readonly votes: Record<string, string>;
}

async function castThroughTheApi(
  request: APIRequestContext,
  address: string,
  clock: ScenarioClock,
  { publicId, name, votes }: ApiVote,
): Promise<number> {
  const answer = await request.post(`/api/public/events/${publicId}/participations`, {
    headers: {
      'x-vote-token': randomBytes(16).toString('base64url'),
      ...scenarioHeaders(clock, address),
    },
    data: { name, votes },
  });
  return answer.status();
}

When(
  'the API receives a vote with {}',
  async ({ request, events, clock, address, apiAnswer }, problem: string) => {
    const votes = await brokenVotes(events, problem);
    const { publicId } = events.get('Cena de verano').seeded;
    apiAnswer.status = await castThroughTheApi(request, address, clock, {
      publicId,
      name: 'Luis',
      votes,
    });
  },
);

interface VoteContext {
  readonly request: APIRequestContext;
  readonly events: StoredEvents;
  readonly clock: ScenarioClock;
  readonly address: string;
  readonly myVote: MyVote;
}

/**
 * `name` votes on the stored event `title` now, through the API, as the page would send it:
 * available on every option and preferring the last. The vote is kept in `myVote` for the steps
 * that look for it later (in what voting's closing sends, or among the votes stored).
 */
async function voteNow(
  { request, events, clock, address, myVote }: VoteContext,
  title: string,
  name: string,
): Promise<void> {
  const { publicId, optionIds } = events.get(title).seeded;
  const dates = optionDates(events, title);
  const answers = dates.map((_, index): Answer =>
    index === dates.length - 1 ? 'preferred' : 'available',
  );
  const votes = Object.fromEntries(optionIds.map((id, index) => [id, answers[index] ?? '']));
  expect(await castThroughTheApi(request, address, clock, { publicId, name, votes })).toBe(201);
  myVote.name = name;
  myVote.answers = Object.fromEntries(dates.map((date, index) => [date, answers[index] ?? '']));
}

When('{string} votes', async ({ request, events, clock, address, myVote }, name: string) => {
  await voteNow({ request, events, clock, address, myVote }, events.latest.title, name);
});

// On the event as it is stored now, unlike "has voted on", which stores the event again with the
// vote: a page the scenario has open on the event keeps reading it.
When(
  '{string} votes on {string}',
  async ({ request, events, clock, address, myVote }, name: string, title: string) => {
    await voteNow({ request, events, clock, address, myVote }, title, name);
  },
);

async function expectKept(events: StoredEvents, myVote: MyVote): Promise<void> {
  const states = optionDates(events).map((date) => myVote.answers[date]);
  expect(await events.votesOf(events.latest.title)).toEqual([{ name: myVote.name, states }]);
}

Then('the vote of {string} is kept', async ({ events, myVote }, name: string) => {
  expect(myVote.name).toBe(name);
  await expectKept(events, myVote);
});

Then('my vote is still the one I sent', async ({ events, myVote }) => {
  await expectKept(events, myVote);
});

Then('it answers {int} and nothing is stored', async ({ events, apiAnswer }, status: number) => {
  expect(apiAnswer.status).toBe(status);
  expect(await events.votesOf('Cena de verano')).toEqual([]);
});
