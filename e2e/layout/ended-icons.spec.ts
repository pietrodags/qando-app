// The card the voting page shows once voting has ended draws its state's icon in a coloured
// circle: a calendar with a check when a date was confirmed, a calendar crossed out when the
// event was cancelled. The two calendars are drawn the same size in their circles, so the cards
// read as one family. The API is answered here, so these run against any URL.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';

const participationId = 'e'.repeat(22);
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

/** The size of the ended card's drawing, in CSS pixels, with the API answering `answer`. */
async function drawing(
  page: Page,
  answer: { status?: number; json: object },
): Promise<{ width: number; height: number }> {
  const url = `**/api/public/events/${participationId}`;
  await page.unroute(url);
  await page.route(url, (route) => route.fulfill(answer));
  await page.goto(`/vote/${participationId}`);
  const svg = page.locator('app-vote-ended .icon svg');
  await expect(svg).toBeVisible();
  return svg.evaluate((element: SVGSVGElement) => {
    const scale = element.getBoundingClientRect().width / element.viewBox.baseVal.width;
    const box = element.getBBox();
    return { width: box.width * scale, height: box.height * scale };
  });
}

test("the cancelled card's crossed-out calendar is drawn the size of the confirmed card's calendar", async ({
  page,
}) => {
  const calendar = await drawing(page, confirmed);
  const crossedOut = await drawing(page, cancelled);

  expect(Math.abs(crossedOut.width - calendar.width)).toBeLessThan(2);
  expect(Math.abs(crossedOut.height - calendar.height)).toBeLessThan(2);
});
