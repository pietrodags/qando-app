// The bands of the times step, measured on screen: the saved times' shadow, the frame of a saved
// time under the mouse and the band of a saved time pinned are narrower than a marked time's band,
// and a range being made is drawn as the dates' calendar draws a drag.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { columns, mark, openTimes, pill, save } from './times-step.js';

/** Every hour has its row, in order, whatever it shows. */
const row = (column: Locator, hour: number): Locator => column.locator('.hours > .row').nth(hour);

type Rgb = readonly [number, number, number];

const TOKENS = {
  band: '--q-available-bg',
  shadow: '--q-saved-overlay-bg',
  frame: '--q-available-soft-bg',
  lit: '--q-lit',
  white: '--q-surface',
} as const;

type Ink = keyof typeof TOKENS;

async function inks(page: Page): Promise<Record<Ink, Rgb>> {
  return page.evaluate((tokens) => {
    const read = (token: string): [number, number, number] => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = `var(${token})`;
      const [red = 0, green = 0, blue = 0] = (
        getComputedStyle(probe).color.match(/\d+/g) ?? []
      ).map(Number);
      probe.remove();
      return [red, green, blue];
    };
    return {
      band: read(tokens.band),
      shadow: read(tokens.shadow),
      frame: read(tokens.frame),
      lit: read(tokens.lit),
      white: read(tokens.white),
    };
  }, TOKENS);
}

/** The colour of each pixel of a box of the page one pixel wide or one pixel high, in order. */
async function pixels(
  page: Page,
  clip: { x: number; y: number; width: number; height: number },
): Promise<Rgb[]> {
  const shot = await page.screenshot({ clip, scale: 'css' });
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas to read the screenshot');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const read: [number, number, number][] = [];
    for (let index = 0; index < data.length; index += 4) {
      read.push([data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0]);
    }
    return read;
  }, shot.toString('base64'));
}

async function boxOf(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Not on screen');
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
}

/** The pixels across the row of `hour`, `down` pixels under its top. */
async function across(column: Locator, hour: number, down: number): Promise<Rgb[]> {
  const box = await boxOf(row(column, hour));
  return pixels(column.page(), { x: box.x, y: box.y + down, width: box.width, height: 1 });
}

const near = (pixel: Rgb, ink: Rgb): boolean =>
  pixel.every((channel, index) => Math.abs(channel - (ink[index] ?? 0)) <= 2);

/** Where `ink` begins and ends along the pixels, both included. */
function extent(line: readonly Rgb[], ink: Rgb): { start: number; end: number } {
  const start = line.findIndex((pixel) => near(pixel, ink));
  const end = line.findLastIndex((pixel) => near(pixel, ink));
  expect(start, 'the colour is not drawn there').toBeGreaterThanOrEqual(0);
  return { start, end };
}

/** The runs of the inks along the pixels, as "band 35"; a pixel of no ink ends a run. */
function runs(line: readonly Rgb[], colours: Record<Ink, Rgb>): string[] {
  const named = line.map(
    (pixel) => (Object.keys(colours) as Ink[]).find((ink) => near(pixel, colours[ink])) ?? 'other',
  );
  const found: { ink: string; length: number }[] = [];
  for (const ink of named) {
    const last = found.at(-1);
    if (last?.ink === ink) last.length += 1;
    else found.push({ ink, length: 1 });
  }
  return found
    .filter(({ ink }) => ink !== 'other')
    .map(({ ink, length }) => `${ink} ${String(length)}`);
}

/** Off by one pixel at most, where a band of an odd width is centred. */
function expectAbout(actual: number, expected: number, what: string): void {
  expect(Math.abs(actual - expected), `${what}: ${String(actual)}`).toBeLessThanOrEqual(1);
}

async function blur(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.mouse.move(0, 0);
}

/** 9:00 marked, 11:00 saved: the band and the shadow side by side, three rows apart. */
async function markedAndSaved(page: Page): Promise<Locator> {
  await openTimes(page);
  const column = columns(page).first();
  await save(page, column, 11);
  await mark(page, column, 9);
  await blur(page);
  return column;
}

test('the saved times’ shadow is narrower than a marked time’s band, by 10 px on each side', async ({
  page,
}) => {
  const column = await markedAndSaved(page);
  const colours = await inks(page);

  const band = extent(await across(column, 9, 3), colours.band);
  const shadow = extent(await across(column, 11, 3), colours.shadow);

  expectAbout(shadow.start - band.start, 10, 'left');
  expectAbout(band.end - shadow.end, 10, 'right');
});

test('the frame of a saved time under the mouse lies around its shadow, 5 px in from a marked time’s band, and a pinned saved time fills it', async ({
  page,
}) => {
  const column = await markedAndSaved(page);
  const colours = await inks(page);
  const band = extent(await across(column, 9, 3), colours.band);
  const view = pill(column, '11:00').locator('button.pill-view');

  await view.hover();
  const frame = extent(await across(column, 11, 2), colours.frame);
  expectAbout(frame.start - band.start, 5, 'left');
  expectAbout(band.end - frame.end, 5, 'right');
  // Under its top side, its left side ends where the shadow begins.
  const inside = await across(column, 11, 12);
  expectAbout(extent(inside, colours.shadow).start - frame.start, 5, 'side');

  await view.click();
  await page.mouse.move(0, 0);
  const pinned = extent(await across(column, 11, 3), colours.frame);
  expectAbout(pinned.start, frame.start, 'pinned left');
  expectAbout(pinned.end, frame.end, 'pinned right');
});

test('a time marked on a saved band has as much white above it as under it', async ({ page }) => {
  await openTimes(page);
  const column = columns(page).first();
  await row(column, 9).locator('button.time').focus();
  for (const key of ['Shift+Enter', 'ArrowDown', 'ArrowDown', 'Enter']) {
    await page.keyboard.press(key);
  }
  await row(column, 11).locator('button.save').focus();
  await page.keyboard.press('Enter');
  await expect(pill(column, '9:00')).toHaveCount(1);
  await mark(page, column, 10);
  await blur(page);
  const colours = await inks(page);
  const shadow = extent(await across(column, 9, 3), colours.shadow);
  const top = await boxOf(row(column, 9));
  const bottom = await boxOf(row(column, 11));

  // Down the left of the shadow, clear of the hours' digits.
  const line = await pixels(page, {
    x: top.x + shadow.start + 1,
    y: top.y,
    width: 1,
    height: bottom.y + bottom.height - top.y,
  });

  const drawn = runs(line, colours);
  expect(drawn.map((each) => each.split(' ')[0])).toEqual([
    'shadow',
    'white',
    'band',
    'white',
    'shadow',
  ]);
  expect(drawn[1]).toBe(drawn[3]);
});

test('a range being made is drawn as the dates’ calendar draws a drag, and one band once released', async ({
  page,
}) => {
  await openTimes(page);
  const column = columns(page).first();
  const colours = await inks(page);
  const from = await boxOf(row(column, 9).locator('button.time'));
  const to = await boxOf(row(column, 11).locator('button.time'));

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });

  // The hour pressed filled with the strong green.
  const anchor = extent(await across(column, 9, 3), colours.lit);
  // The hours between outlined with a thin line of a marked time's green, white inside.
  const way = await across(column, 10, 5);
  const outline = extent(way, colours.band);
  expect([outline.start, outline.end]).toEqual([anchor.start, anchor.end]);
  expect(runs(way.slice(anchor.start, anchor.end + 1), colours)).toEqual([
    'band 2',
    expect.stringMatching(/^white \d+$/),
    'band 2',
  ]);
  // The hour reached ringed with a thick line of the strong green, white inside.
  const reached = await across(column, 11, 6);
  expect(runs(reached.slice(anchor.start, anchor.end + 1), colours)).toEqual([
    'lit 4',
    expect.stringMatching(/^white \d+$/),
    'lit 4',
  ]);

  await page.mouse.up();
  await page.mouse.move(0, 0);
  const band = extent(await across(column, 10, 3), colours.band);
  expect([band.start, band.end]).toEqual([anchor.start, anchor.end]);
});
