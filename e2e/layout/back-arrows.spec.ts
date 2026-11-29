// The way back from the pages under another, as the browser lays them out: the management page
// opened from "Mis eventos" (its event, its cancelled card, its refusal) and the results opened
// from the management page (also cancelled meanwhile) show an arrow back at the top of their
// title, in the middle of its first line, beside it and never over it, the title still centred
// in its card; opened from their own link, none. Their corner labels stand where the wizard's
// steps have theirs, as large, each with its own dot, and the two titles stand as far from the
// top of their card. The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep, stepsSettled } from '../steps/step-card.js';

/** Long enough to wrap on a phone, so the arrow is measured against the first of its lines. */
const LONG_TITLE = 'Cena de cumpleaños de la abuela María en el pueblo';
const eventId = 'm'.repeat(22);
const resultsId = 'r'.repeat(22);
const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };

/** The dot of the management and results pages' corner label, #8eb4c8. */
const PAGE_DOT = 'rgb(142, 180, 200)';
/** The dot of the wizard's steps, #ff9a79. */
const STEP_DOT = 'rgb(255, 154, 121)';

interface Box {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

function boxOf(element: Locator): Promise<Box> {
  return element.evaluate((node) => {
    const { top, right, bottom, left } = node.getBoundingClientRect();
    return { top, right, bottom, left };
  });
}

/** The boxes of the lines of a title's text, the first line first. */
function linesOf(title: Locator): Promise<Box[]> {
  return title.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return [...range.getClientRects()]
      .filter(({ width }) => width > 0)
      .map(({ top, right, bottom, left }) => ({ top, right, bottom, left }));
  });
}

const middle = (box: Box): number => (box.top + box.bottom) / 2;

/** The account signed in, its one event in "Mis eventos", as the management page reads it. */
async function answerTheApi(page: Page, title: string): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-06-15T10:00:00+02:00'));
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
  );
  await page.route('**/api/me/events', (route) =>
    route.fulfill({
      json: [
        {
          id: eventId,
          title,
          state: 'open',
          deadline: '2026-07-01',
          voters: 2,
          createdAt: '2026-06-01T10:00:00.000Z',
        },
      ],
    }),
  );
  await page.route(`**/api/events/${eventId}`, (route) =>
    route.fulfill({
      // Cancelling the event answers its title, which the cancelled card keeps.
      json:
        route.request().method() === 'DELETE'
          ? { title }
          : {
              title,
              timeZone: 'Europe/Madrid',
              deadline: '2026-07-01',
              state: 'open',
              options: [july10],
              confirmedOption: null,
              voters: 2,
              recommendedOptionIds: [july10.id],
              participationId: eventId,
              resultsId,
              emails: [],
            },
    }),
  );
  await page.route(`**/api/results/${resultsId}`, (route) =>
    route.fulfill({
      json: {
        title,
        timeZone: 'Europe/Madrid',
        final: false,
        outcome: 'one',
        voters: 2,
        attending: 2,
        notAttending: 0,
        winnersListed: true,
        winners: [{ option: july10, preferred: 1, available: 1, unavailable: 0 }],
        alternatives: [],
        confirmedOption: null,
      },
    }),
  );
}

function managementCard(page: Page): Locator {
  return page.locator('app-manage-page article.card');
}

function resultsCard(page: Page): Locator {
  return page.locator('app-results-page article.card');
}

/** The management page, opened by pressing its row in "Mis eventos". */
async function manageFromTheList(page: Page): Promise<Locator> {
  await page.goto('/my-events');
  await page.locator('a.row').click();
  await expect(page).toHaveURL(`/manage/${eventId}`);
  const card = managementCard(page);
  await expect(card.locator('h1.title')).toBeVisible();
  return card;
}

/** The results page, opened by pressing the management page's round link to them. */
async function resultsFromTheManagement(page: Page): Promise<Locator> {
  await manageFromTheList(page);
  await page.locator('a.to-results').click();
  await expect(page).toHaveURL(`/results/${resultsId}`);
  const card = resultsCard(page);
  await expect(card.locator('h1.title')).toBeVisible();
  return card;
}

/** Where a card's corner label stands from its card's top and right edges, its size and dot. */
async function cornerOf(card: Locator, label: Locator) {
  await expect(label).toBeVisible();
  const [box, around] = await Promise.all([boxOf(label), boxOf(card)]);
  const look = await label.evaluate((node) => ({
    fontSize: getComputedStyle(node).fontSize,
    dot: getComputedStyle(node, '::before').backgroundColor,
  }));
  return { fromTop: box.top - around.top, fromRight: around.right - box.right, ...look };
}

/** The arrow back of a card beside its title, and where both stand in the card. */
async function expectArrowBesideTitle(
  card: Locator,
  label: string,
  href: string,
  title: Locator = card.locator('h1.title'),
): Promise<void> {
  const link = card.getByRole('link', { name: label });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', href);
  const [around, arrow, drawing, heading, lines] = await Promise.all([
    boxOf(card),
    boxOf(link),
    boxOf(link.locator('svg path')),
    boxOf(title),
    linesOf(title),
  ]);
  const svg = await boxOf(link.locator('svg'));
  const firstLine = lines[0];
  expect(firstLine).toBeDefined();
  if (firstLine === undefined) return;

  // In the middle of the title's first line.
  expect(
    Math.abs(middle(svg) - middle(firstLine)),
    `arrow ${middle(svg)}, line ${middle(firstLine)}`,
  ).toBeLessThanOrEqual(1.5);
  // Beside the title, never over it, and the title still centred in the card.
  expect(
    heading.left,
    `title from ${heading.left}, arrow to ${arrow.right}`,
  ).toBeGreaterThanOrEqual(arrow.right);
  const gaps = { left: heading.left - around.left, right: around.right - heading.right };
  expect(Math.abs(gaps.left - gaps.right), JSON.stringify(gaps)).toBeLessThanOrEqual(1);
  // The chevron drawn about 20 px in from the card's left edge: where its line's ink begins, half
  // the line's width before the point of its path (the path's box leaves the line's width out).
  const halfLine = await link.locator('svg path').evaluate((path: SVGPathElement) => {
    const svg = path.ownerSVGElement;
    const scale = svg ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1;
    return (parseFloat(getComputedStyle(path).strokeWidth) * scale) / 2;
  });
  const inset = drawing.left - halfLine - around.left;
  expect(inset, `chevron at ${inset}px`).toBeGreaterThanOrEqual(19);
  expect(inset, `chevron at ${inset}px`).toBeLessThanOrEqual(21);
}

test.beforeEach(async ({ page }) => {
  await answerTheApi(page, LONG_TITLE);
});

test("the pages' corner labels stand where the steps' do, as large, each with its dot", async ({
  page,
}) => {
  await page.goto('/');
  await stepsSettled(page);
  const step = currentStep(page);
  const steps = await cornerOf(step, step.locator('.step-label'));

  await page.goto(`/manage/${eventId}`);
  const management = await cornerOf(managementCard(page), managementCard(page).locator('.corner'));
  await page.goto(`/results/${resultsId}`);
  const results = await cornerOf(resultsCard(page), resultsCard(page).locator('.corner'));

  for (const corner of [management, results]) {
    expect(
      Math.abs(corner.fromTop - steps.fromTop),
      JSON.stringify({ corner, steps }),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(corner.fromRight - steps.fromRight),
      JSON.stringify({ corner, steps }),
    ).toBeLessThanOrEqual(1);
    expect(corner.fontSize).toBe(steps.fontSize);
    expect(corner.dot).toBe(PAGE_DOT);
  }
  expect(steps.dot).toBe(STEP_DOT);
});

test("the management page's title stands as far from its card's top as the results' title", async ({
  page,
}) => {
  const fromTop = async (card: Locator): Promise<number> => {
    const title = card.locator('h1.title');
    await expect(title).toBeVisible();
    const [box, around] = await Promise.all([boxOf(title), boxOf(card)]);
    return box.top - around.top;
  };
  await page.goto(`/manage/${eventId}`);
  const management = await fromTop(managementCard(page));
  await page.goto(`/results/${resultsId}`);
  const results = await fromTop(resultsCard(page));

  expect(
    Math.abs(management - results),
    `management ${management}, results ${results}`,
  ).toBeLessThanOrEqual(1);
});

test('the management page opened from "Mis eventos" has its arrow back beside the title', async ({
  page,
}, testInfo) => {
  const card = await manageFromTheList(page);
  if (testInfo.project.name === 'layout phone') {
    expect((await linesOf(card.locator('h1.title'))).length).toBeGreaterThan(1);
  }

  await expectArrowBesideTitle(card, 'Volver a Mis eventos', '/my-events');
  // A reload keeps it: the browser keeps the state of the page's entry in its history.
  await page.reload();
  await expect(card.getByRole('link', { name: 'Volver a Mis eventos' })).toBeVisible();
});

test('the results opened from the management page have their arrow back beside the title', async ({
  page,
}, testInfo) => {
  const card = await resultsFromTheManagement(page);
  if (testInfo.project.name === 'layout phone') {
    expect((await linesOf(card.locator('h1.title'))).length).toBeGreaterThan(1);
  }

  await expectArrowBesideTitle(card, 'Volver a la gestión', `/manage/${eventId}`);
});

test('the cancelled card, once the event is cancelled there, has its arrow back beside the title', async ({
  page,
}, testInfo) => {
  await manageFromTheList(page);
  await page.locator('app-cancel-event button.cancel').click();
  await page.locator('dialog').getByRole('button', { name: 'Cancelar evento' }).click();
  const card = page.locator('app-manage-page app-vote-ended');
  await expect(card.getByRole('heading', { name: 'Evento cancelado' })).toBeVisible();
  if (testInfo.project.name === 'layout phone') {
    expect((await linesOf(card.locator('h1.title'))).length).toBeGreaterThan(1);
  }

  await expectArrowBesideTitle(card, 'Volver a Mis eventos', '/my-events');
});

test('the refusal opened from "Mis eventos" has its arrow back beside its heading', async ({
  page,
}) => {
  // The last route set answers first: the session no longer manages the event.
  await page.route(`**/api/events/${eventId}`, (route) =>
    route.fulfill({
      status: 403,
      json: { error: { code: 'FORBIDDEN', message: 'Forbidden', details: [] } },
    }),
  );
  await page.goto('/my-events');
  await page.locator('a.row').click();
  const card = page.locator('app-manage-page article.refused');
  await expect(card.locator('h1')).toBeVisible();

  await expectArrowBesideTitle(card, 'Volver a Mis eventos', '/my-events', card.locator('h1'));
});

test('the results of an event cancelled meanwhile, opened from the management page, have their arrow back', async ({
  page,
}) => {
  await manageFromTheList(page);
  // The last route set answers first: the event was cancelled since its page was read.
  await page.route(`**/api/results/${resultsId}`, (route) =>
    route.fulfill({
      status: 410,
      json: { error: { code: 'EVENT_CANCELLED', message: 'Gone', details: [], title: LONG_TITLE } },
    }),
  );
  await page.locator('a.to-results').click();
  const card = page.locator('app-results-page app-vote-ended');
  await expect(card.getByRole('heading', { name: 'Evento cancelado' })).toBeVisible();

  await expectArrowBesideTitle(card, 'Volver a la gestión', `/manage/${eventId}`);
});

test('opened from their own link, neither page has an arrow back', async ({ page }) => {
  await page.goto(`/manage/${eventId}`);
  await expect(managementCard(page).locator('h1.title')).toBeVisible();
  await expect(page.locator('app-back-link')).toHaveCount(0);

  await page.goto(`/results/${resultsId}`);
  await expect(resultsCard(page).locator('h1.title')).toBeVisible();
  await expect(page.locator('app-back-link')).toHaveCount(0);
});
