// The share block as the browser lays it out, with the device's share sheet (six icons) and
// without one (five): the round icons on one line in the middle of their block, 50 px on the cards
// (the results page, the cancelled card) and 40 px under the management page's links; where a row
// has no room for its icons it shrinks as a whole, never wrapping (a 375 px phone's card is 283 px
// wide, six icons need 375, five 310). The share sheet's icon grows under the mouse as the others
// do. The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { settled } from '../settled.js';

const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };
const managed = 'k'.repeat(22);
const cancelled = 'c'.repeat(22);
const resultsId = 'r'.repeat(22);
// Discord's icon copies the message and opens Discord: its name says both.
const DISCORD = 'Copiar mensaje y abrir Discord';

const event = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [july10],
  confirmedOption: null,
  voters: 2,
  recommendedOptionIds: [july10.id],
  participationId: managed,
  resultsId,
  emails: [],
};

const results = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  final: false,
  outcome: 'one',
  voters: 3,
  attending: 2,
  notAttending: 1,
  winnersListed: true,
  winners: [{ option: july10, preferred: 1, available: 1, unavailable: 1 }],
  alternatives: [],
  confirmedOption: null,
};

const gone = {
  error: { code: 'EVENT_CANCELLED', message: 'Cancelled', details: [], title: 'Cena de verano' },
};

/** Answers the pages' requests, with no one signed in. */
async function answerApi(page: Page): Promise<void> {
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.route('**/api/results/**', (route) => route.fulfill({ json: results }));
  await page.route(`**/api/events/${managed}`, (route) => route.fulfill({ json: event }));
  await page.route(`**/api/events/${cancelled}`, (route) =>
    route.fulfill({ status: 410, json: gone }),
  );
}

/** A device with the share sheet, or one with none, whatever the browser running the test has. */
async function shareSheet(page: Page, has: boolean): Promise<void> {
  await page.addInitScript((sheet) => {
    if (sheet) {
      Object.defineProperty(navigator, 'share', {
        value: () => Promise.resolve(),
        configurable: true,
      });
    } else {
      Reflect.deleteProperty(Navigator.prototype, 'share');
    }
  }, has);
}

/** The management page of `id`, opened with its token. */
async function manage(page: Page, id: string): Promise<void> {
  await page.goto(`/manage/${id}#t=${'T'.repeat(22)}`);
}

/** Each page that shares, how it opens, its icons' full size and its copy button's name. */
const pages: [string, (page: Page) => Promise<void>, number, string][] = [
  [
    'the results page',
    (page) => page.goto(`/results/${resultsId}`).then(() => undefined),
    50,
    'Copiar enlace',
  ],
  [
    "the management page's links",
    async (page) => {
      await manage(page, managed);
      const links = page.getByRole('button', { name: 'Enlaces', exact: true });
      await links.click();
      await expect(links).toHaveAttribute('aria-expanded', 'true');
    },
    40,
    'Copiar enlace',
  ],
  // A message with nothing to link to: its copy button copies the message.
  ['the cancelled card', (page) => manage(page, cancelled), 50, 'Copiar mensaje'],
];

/** The icons' names in their order, with the share sheet or without it. */
function names(sheet: boolean, copy: string): string[] {
  return sheet
    ? ['WhatsApp', DISCORD, 'Telegram', 'Compartir', 'Email', copy]
    : ['WhatsApp', DISCORD, 'Telegram', 'Email', copy];
}

/** Each share block's room, and its icons' boxes. */
function rows(blocks: Locator) {
  return blocks.evaluateAll((all) =>
    all.map((block) => {
      const style = getComputedStyle(block);
      const edge = block.getBoundingClientRect();
      const room = {
        left: edge.left + parseFloat(style.paddingLeft),
        right: edge.right - parseFloat(style.paddingRight),
      };
      const icons = Array.from(block.querySelectorAll('.row > *'), (icon) => {
        const box = icon.getBoundingClientRect();
        return {
          name: icon.getAttribute('title'),
          left: box.left,
          right: box.right,
          top: box.top,
          width: box.width,
          height: box.height,
        };
      });
      return { room, icons };
    }),
  );
}

/** That every share block shows `shown` on one line, centred, `size` px wide where they fit. */
async function expectOneLine(page: Page, size: number, shown: string[]): Promise<void> {
  const blocks = page.locator('app-share-links');
  await expect(blocks.first()).toBeVisible();
  await settled(page);
  const found = await rows(blocks);
  expect(found.length).toBeGreaterThan(0);
  for (const { room, icons } of found) {
    expect(icons.map(({ name }) => name)).toEqual(shown);
    // The icons and the gaps between them, three tenths of an icon each, in icons.
    const span = shown.length + (shown.length - 1) * 0.3;
    const expected = Math.min(size, (room.right - room.left) / span);
    for (const icon of icons) {
      expect(icon.width).toBeCloseTo(expected, 0);
      expect(icon.height).toBeCloseTo(expected, 0);
      expect(icon.top).toBeCloseTo(icons[0]!.top, 0);
    }
    const left = icons[0]!.left - room.left;
    const right = room.right - icons.at(-1)!.right;
    expect(left).toBeGreaterThanOrEqual(-0.5);
    expect(right).toBeGreaterThanOrEqual(-0.5);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
  }
}

test.beforeEach(async ({ page }) => {
  await answerApi(page);
});

for (const sheet of [true, false]) {
  const device = sheet ? 'with a share sheet' : 'with no share sheet';

  for (const [name, open, size, copy] of pages) {
    test(`${device}, ${name} shares on one line in the middle, its icons ${size} px where they fit`, async ({
      page,
    }) => {
      await shareSheet(page, sheet);
      await open(page);
      await expectOneLine(page, size, names(sheet, copy));
    });
  }

  test.describe(`at 320 px wide, ${device}`, () => {
    test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
    test.beforeEach(() => {
      test.skip(test.info().project.name !== 'layout phone', 'once, with the phone');
    });

    for (const [name, open, size, copy] of pages) {
      test(`At 320 px wide, ${device}, ${name} shares on one line, its icons shrunk to fit`, async ({
        page,
      }) => {
        await shareSheet(page, sheet);
        await open(page);
        await expectOneLine(page, size, names(sheet, copy));
      });
    }
  });
}

test("the share sheet's icon grows under the mouse as the other icons do", async ({ page }) => {
  test.skip(test.info().project.name !== 'layout desktop', 'with a mouse');
  await shareSheet(page, true);
  await pages[0]![1](page);
  for (const name of ['Compartir', 'Email']) {
    const icon = page
      .getByRole('button', { name, exact: true })
      .or(page.getByRole('link', { name, exact: true }));
    await icon.hover();
    await expect
      .poll(() => icon.evaluate((element) => getComputedStyle(element).transform))
      .toBe('matrix(1.1, 0, 0, 1.1, 0, 0)');
  }
});
