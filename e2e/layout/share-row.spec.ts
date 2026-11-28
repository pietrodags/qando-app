// The share block as the browser lays it out, on a device with a share sheet (five icons): the
// round icons on one line in the middle of their block, 50 px on the cards (the results page, the
// cancelled card) and 40 px under the management page's links; where a row has no room for them it
// shrinks as a whole, never wrapping (a 375 px phone's card is 283 px wide, five icons need 310).
// The API is answered here, so nothing is stored.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { settled } from '../settled.js';

const july10 = { id: randomUUID(), dates: { kind: 'single', date: '2026-07-10' }, time: null };
const managed = 'k'.repeat(22);
const cancelled = 'c'.repeat(22);
const resultsId = 'r'.repeat(22);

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

/** Answers the pages' requests, with no one signed in, on a device with a share sheet. */
async function answerApi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: () => Promise.resolve(),
      configurable: true,
    });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.route('**/api/results/**', (route) => route.fulfill({ json: results }));
  await page.route(`**/api/events/${managed}`, (route) => route.fulfill({ json: event }));
  await page.route(`**/api/events/${cancelled}`, (route) =>
    route.fulfill({ status: 410, json: gone }),
  );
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

async function expectOneLine(page: Page, size: number, copy: string): Promise<void> {
  const blocks = page.locator('app-share-links');
  await expect(blocks.first()).toBeVisible();
  await settled(page);
  const found = await rows(blocks);
  expect(found.length).toBeGreaterThan(0);
  for (const { room, icons } of found) {
    expect(icons.map(({ name }) => name)).toEqual([
      'WhatsApp',
      'Telegram',
      'Compartir',
      'Email',
      copy,
    ]);
    // Five icons and four gaps of three tenths of an icon: 6.2 icons wide at their full size.
    const expected = Math.min(size, (room.right - room.left) / 6.2);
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

for (const [name, open, size, copy] of pages) {
  test(`${name} shares on one line in the middle, its icons ${size} px where they fit`, async ({
    page,
  }) => {
    await open(page);
    await expectOneLine(page, size, copy);
  });
}

test.describe('at 320 px wide', () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'layout phone', 'once, with the phone');
  });

  for (const [name, open, size, copy] of pages) {
    test(`At 320 px wide, ${name} shares on one line, its icons shrunk to fit`, async ({
      page,
    }) => {
      await open(page);
      await expectOneLine(page, size, copy);
    });
  }
});
