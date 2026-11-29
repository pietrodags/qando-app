// The calendars of an event that has ended, each in a coloured circle: with a check on the voting
// page's card and the management page's once a date was confirmed, crossed out on the card of a
// cancelled event. The three are the same calendar, drawn from the same corner of their icon and
// as tall, so the cards read as one family. The API is answered here, so these run against any
// URL.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';

const participationId = 'e'.repeat(22);
const managementId = 'm'.repeat(22);
const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };

const confirmed = {
  json: {
    title: 'Cena de verano',
    organizerName: 'Ana',
    note: null,
    deadline: '2026-07-01',
    timeZone: 'Europe/Madrid',
    anonymous: false,
    state: 'confirmed',
    options: [july10],
    confirmedOption: july10,
  },
};

const cancelled = {
  status: 410,
  json: {
    error: { code: 'EVENT_CANCELLED', message: 'Cancelled', details: [], title: 'Cena de verano' },
  },
};

/** The same event as its organizer manages it. */
const managed = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'confirmed',
  options: [july10],
  confirmedOption: july10,
  voters: 3,
  recommendedOptionIds: [july10.id],
  participationId,
  resultsId: 'r'.repeat(22),
  emails: [{ type: 'summary', status: 'sent', sentAt: '2026-06-15T10:00:00.000Z' }],
};

/** Where the drawing starts in its icon and how tall it is, in the icon's own units. */
async function drawingIn(svg: Locator): Promise<{ left: number; top: number; height: number }> {
  await expect(svg).toBeVisible();
  return svg.evaluate((element: SVGSVGElement) => {
    const box = element.getBBox();
    return { left: box.x, top: box.y, height: box.height };
  });
}

/** The voting page's ended card's drawing, with the API answering `answer`. */
async function votingCard(page: Page, answer: { status?: number; json: object }) {
  const url = `**/api/public/events/${participationId}`;
  await page.unroute(url);
  await page.route(url, (route) => route.fulfill(answer));
  await page.goto(`/vote/${participationId}`);
  return drawingIn(page.locator('app-vote-ended .icon svg'));
}

/** The management page's confirmed date's drawing. */
async function managementCard(page: Page) {
  await page.addInitScript((id) => {
    localStorage.setItem(`qando.managementToken.${id}`, 't'.repeat(22));
  }, managementId);
  await page.route(`**/api/events/${managementId}`, (route) => route.fulfill({ json: managed }));
  await page.goto(`/manage/${managementId}`);
  return drawingIn(page.locator('app-final-date .confirmed .icon svg'));
}

/** The same calendar: from the same corner, as tall (a cross may reach past its right side). */
function expectSameCalendar(
  drawn: { left: number; top: number; height: number },
  calendar: { left: number; top: number; height: number },
): void {
  expect(drawn.left).toBeCloseTo(calendar.left, 1);
  expect(drawn.top).toBeCloseTo(calendar.top, 1);
  expect(drawn.height).toBeCloseTo(calendar.height, 1);
}

test('the confirmed and the cancelled cards draw the same calendar', async ({ page }) => {
  const checked = await votingCard(page, confirmed);
  const crossedOut = await votingCard(page, cancelled);

  expectSameCalendar(crossedOut, checked);
});

test("the management page's confirmed date draws the voting page's calendar", async ({ page }) => {
  const voting = await votingCard(page, confirmed);
  const management = await managementCard(page);

  expectSameCalendar(management, voting);
});
