import { expect, type Locator, type Page, test } from '@playwright/test';
import { fadesOf, fadesOnPress, holdFades, stillAll } from './held-fades.js';
import { expectReadable } from './screen-colours.js';
import { columns, mark, openTimes, pill } from './times-step.js';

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

async function across(column: Locator, hour: number, down: number): Promise<Rgb[]> {
  const box = await boxOf(row(column, hour));
  return pixels(column.page(), { x: box.x, y: box.y + down, width: box.width, height: 1 });
}

const near = (pixel: Rgb, ink: Rgb): boolean =>
  pixel.every((channel, index) => Math.abs(channel - (ink[index] ?? 0)) <= 2);

function extent(line: readonly Rgb[], ink: Rgb): { start: number; end: number } {
  const start = line.findIndex((pixel) => near(pixel, ink));
  const end = line.findLastIndex((pixel) => near(pixel, ink));
  expect(start, 'the colour is not drawn there').toBeGreaterThanOrEqual(0);
  return { start, end };
}

/**
 * The runs of the inks along the pixels, as "band 35". Pixels of no ink are left out: the digits
 * and arrows over a band do not cut it in two.
 */
function runs(line: readonly Rgb[], colours: Record<Ink, Rgb>): string[] {
  const named = line.map(
    (pixel) => (Object.keys(colours) as Ink[]).find((ink) => near(pixel, colours[ink])) ?? 'other',
  );
  const found: { ink: string; length: number }[] = [];
  for (const ink of named.filter((each) => each !== 'other')) {
    const last = found.at(-1);
    if (last?.ink === ink) last.length += 1;
    else found.push({ ink, length: 1 });
  }
  return found.map(({ ink, length }) => `${ink} ${String(length)}`);
}

/** Off by one pixel at most, where a band of an odd width is centred. */
function expectAbout(actual: number, expected: number, what: string): void {
  expect(Math.abs(actual - expected), `${what}: ${String(actual)}`).toBeLessThanOrEqual(1);
}

/**
 * Where a marked time's band is across its row: on its hour's button. Not read from the pixels: by
 * the list's side, where a finger's band begins, the well's shadow darkens it.
 */
async function bandOf(column: Locator, hour: number): Promise<{ start: number; end: number }> {
  const [box, time] = await Promise.all([
    boxOf(row(column, hour)),
    boxOf(row(column, hour).locator('button.time')),
  ]);
  return { start: time.x - box.x, end: time.x - box.x + time.width - 1 };
}

async function blur(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
  });
  await page.mouse.move(0, 0);
}

async function acrossGapUnder(column: Locator, hour: number): Promise<Rgb[]> {
  const box = await boxOf(row(column, hour));
  return across(column, hour, box.height + 2);
}

async function makeRange(page: Page, column: Locator, first: number, last: number): Promise<void> {
  await row(column, first).locator('button.time').focus();
  await page.keyboard.press('Shift+Enter');
  for (let hour = first; hour < last; hour += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
}

async function saveRange(page: Page, column: Locator, first: number, last: number): Promise<void> {
  await makeRange(page, column, first, last);
  await row(column, last).locator('button.save').focus();
  await page.keyboard.press('Enter');
  await expect(pill(column, `${String(first)}:00`)).toHaveCount(1);
}

async function markedAndSaved(page: Page): Promise<Locator> {
  await openTimes(page);
  const column = columns(page).first();
  await saveRange(page, column, 11, 12);
  await mark(page, column, 9);
  await blur(page);
  return column;
}

for (const finger of [false, true]) {
  test.describe(finger ? 'with a finger' : 'with a mouse', () => {
    test.use({ hasTouch: finger });

    test('the saved times’ shadow is narrower than a marked time’s band, by 10 px on each side, across the gaps of a saved range too', async ({
      page,
    }) => {
      const column = await markedAndSaved(page);
      const colours = await inks(page);

      const band = await bandOf(column, 9);
      const shadow = extent(await across(column, 11, 3), colours.shadow);
      const gap = extent(await acrossGapUnder(column, 11), colours.shadow);

      expectAbout(shadow.start - band.start, 10, 'left');
      expectAbout(band.end - shadow.end, 10, 'right');
      expectAbout(gap.start, shadow.start, 'gap left');
      expectAbout(gap.end, shadow.end, 'gap right');
    });

    test('a saved time pinned by a press on its pill is narrower than a marked time’s band, by 5 px on each side, across its gaps too', async ({
      page,
    }) => {
      const column = await markedAndSaved(page);
      const colours = await inks(page);
      const band = await bandOf(column, 9);

      await pill(column, '11:00').locator('button.pill-view').click();
      await page.mouse.move(0, 0);

      const pinned = extent(await across(column, 11, 3), colours.frame);
      const gap = extent(await acrossGapUnder(column, 11), colours.frame);
      expectAbout(pinned.start - band.start, 5, 'left');
      expectAbout(band.end - pinned.end, 5, 'right');
      expectAbout(gap.start, pinned.start, 'gap left');
      expectAbout(gap.end, pinned.end, 'gap right');
    });

    test('a time marked on a saved band has as much white above it as under it', async ({
      page,
    }) => {
      await openTimes(page);
      const column = columns(page).first();
      await saveRange(page, column, 9, 11);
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

    for (const { marked, where } of [
      { marked: 10, where: 'right under' },
      { marked: 11, where: 'over the end of' },
    ]) {
      test(`a saved time pinned ${where} a marked range is apart from it, white between them`, async ({
        page,
      }) => {
        await openTimes(page);
        const column = columns(page).first();
        await saveRange(page, column, 11, 12);
        await makeRange(page, column, 9, marked);
        await pill(column, '11:00').locator('button.pill-view').click();
        await page.mouse.move(0, 0);
        const colours = await inks(page);
        const pinned = extent(await across(column, 11, 3), colours.frame);
        const top = await boxOf(row(column, 10));
        const bottom = await boxOf(row(column, 11));

        const line = await pixels(page, {
          x: top.x + pinned.start + 1,
          y: top.y,
          width: 1,
          height: bottom.y + bottom.height - top.y,
        });

        expect(runs(line, colours).map((each) => each.split(' ')[0])).toEqual([
          'band',
          'white',
          'frame',
        ]);
      });
    }
  });
}

test('the frame of a saved time under the mouse lies around its shadow, 5 px in from a marked time’s band', async ({
  page,
}) => {
  const column = await markedAndSaved(page);
  const colours = await inks(page);
  const band = await bandOf(column, 9);

  await pill(column, '11:00').locator('button.pill-view').hover();

  const frame = extent(await across(column, 11, 2), colours.frame);
  expectAbout(frame.start - band.start, 5, 'left');
  expectAbout(band.end - frame.end, 5, 'right');
  // Under its top side, its left side ends where the shadow begins.
  const inside = await across(column, 11, 12);
  expectAbout(extent(inside, colours.shadow).start - frame.start, 5, 'side');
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

  const anchor = extent(await across(column, 9, 3), colours.lit);
  const way = await across(column, 10, 5);
  const outline = extent(way, colours.band);
  expect([outline.start, outline.end]).toEqual([anchor.start, anchor.end]);
  expect(runs(way.slice(anchor.start, anchor.end + 1), colours)).toEqual([
    'band 2',
    expect.stringMatching(/^white \d+$/),
    'band 2',
  ]);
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

test('a time marked under a range being made stays drawn as marked until the release', async ({
  page,
}) => {
  await openTimes(page);
  const column = columns(page).first();
  await mark(page, column, 10);
  await blur(page);
  const colours = await inks(page);
  const band = await bandOf(column, 9);
  const from = await boxOf(row(column, 9).locator('button.time'));
  const to = await boxOf(row(column, 12).locator('button.time'));

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });

  const under = (await across(column, 10, 5)).slice(band.start + 1, band.end);
  expect(runs(under, colours).map((each) => each.split(' ')[0])).toEqual(['band']);
  const free = await across(column, 11, 5);
  const outline = extent(free, colours.band);
  expect(runs(free.slice(outline.start, outline.end + 1), colours)).toEqual([
    'band 2',
    expect.stringMatching(/^white \d+$/),
    'band 2',
  ]);
  const weight = (hour: number): Promise<string> =>
    row(column, hour)
      .locator('button.time')
      .evaluate((time) => getComputedStyle(time).fontWeight);
  expect([await weight(10), await weight(11)]).toEqual(['600', '400']);
  await page.mouse.up();
});

test.describe('under the mouse', () => {
  async function background(page: Page, token: string): Promise<string> {
    return page.evaluate((name) => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.backgroundColor = `var(${name})`;
      const { backgroundColor } = getComputedStyle(probe);
      probe.remove();
      return backgroundColor;
    }, token);
  }

  test('an hour not marked takes the tint of a day of the dates’ calendar, across its whole band under the saved times’ shadow, and in a column with no times; a marked hour turns the strong green', async ({
    page,
  }) => {
    const column = await markedAndSaved(page);
    const tint = await background(page, '--q-hover-tint');
    const band = await bandOf(column, 9);
    // Inside the band's sides, which the browser may blend with the white beside them.
    const onBand = async (hour: number): Promise<Rgb[]> =>
      (await across(column, hour, 3)).slice(band.start + 1, band.end);

    await row(column, 15).locator('button.time').hover();
    await expect(row(column, 15).locator('button.time')).toHaveCSS('background-color', tint);
    const [tinted] = await onBand(15);
    if (!tinted) throw new Error('No pixel read on the band');
    expect(new Set((await onBand(15)).map(String))).toEqual(new Set([String(tinted)]));

    await row(column, 11).locator('button.time').hover();
    expect(new Set((await onBand(11)).map(String))).toEqual(new Set([String(tinted)]));

    // The last column, where the card's light is the faintest, is out of the window on a phone.
    for (const [list, hour] of [
      [columns(page).nth(1), 9],
      [columns(page).last(), 17],
    ] as const) {
      const empty = row(list, hour).locator('button.time');
      const box = await empty.boundingBox();
      if (!box || box.x + box.width > (page.viewportSize()?.width ?? 0)) continue;
      await empty.hover();
      await expect(empty).toHaveCSS('background-color', tint);
      await expectReadable(page, empty);
    }

    const marked = row(column, 9).locator('button.time');
    await marked.hover();
    await expect(marked).toHaveCSS('background-color', await background(page, '--q-lit'));
    await expectReadable(page, marked);
  });

  test('the arrows of a marked time take a press on their target over its band, before its hour', async ({
    page,
  }) => {
    await openTimes(page);
    const column = columns(page).first();
    await mark(page, column, 10);
    await blur(page);

    for (const [name, toward] of [
      ['earlier', 1],
      ['later', -1],
    ] as const) {
      const arrow = row(column, 10).locator(`button.${name}`);
      const taken = await arrow.evaluate((element, side) => {
        const { left, right, top, height } = element.getBoundingClientRect();
        const found = document.elementFromPoint(side > 0 ? right + 2 : left - 2, top + height / 2);
        return found !== null && element.contains(found);
      }, toward);
      expect(taken, name).toBe(true);
    }
  });

  test('a range being made with the keys, and the hours around it, keep their look under the mouse', async ({
    page,
  }) => {
    await openTimes(page);
    const column = columns(page).first();
    await row(column, 10).locator('button.time').focus();
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(row(column, 12)).toHaveClass(/\bdrag-reached\b/);
    await stillAll(page);

    for (const hour of [10, 11, 12, 13]) {
      const time = row(column, hour).locator('button.time');
      const look = await time.evaluate((element) => getComputedStyle(element).backgroundColor);
      await time.hover();
      await expect(time).toHaveCSS('background-color', look);
    }
  });

  test('a drag in another column lights nothing it passes over, marked or not, until it is released', async ({
    page,
  }) => {
    const column = await markedAndSaved(page);
    const other = columns(page).nth(1);
    const band = await background(page, '--q-available-bg');
    const from = await boxOf(row(other, 10).locator('button.time'));
    const to = await boxOf(row(other, 12).locator('button.time'));
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });

    for (const [hour, look] of [
      [9, band],
      [10, 'rgba(0, 0, 0, 0)'],
    ] as const) {
      const time = row(column, hour).locator('button.time');
      const box = await boxOf(time);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
      await expect(time).toHaveCSS('background-color', look);
    }
    await page.mouse.up();

    await expect(row(column, 10).locator('button.time')).toHaveCSS(
      'background-color',
      await background(page, '--q-hover-tint'),
    );
  });

  test('a marked range lights whole from any of its hours, across the gaps between them; white stays between it and a range it touches', async ({
    page,
  }) => {
    await openTimes(page);
    const column = columns(page).first();
    await makeRange(page, column, 10, 12);
    await makeRange(page, column, 13, 14);
    await blur(page);
    const colours = await inks(page);
    const band = await bandOf(column, 10);
    // Inside the band's sides, which the browser may blend with the white beside them.
    const onBand = async (line: Promise<Rgb[]>): Promise<string[]> =>
      runs((await line).slice(band.start + 1, band.end), colours).map(
        (each) => each.split(' ')[0] ?? '',
      );
    expect(await onBand(acrossGapUnder(column, 12))).toEqual(['white']);

    await row(column, 11).locator('button.time').hover();
    for (const hour of [10, 11, 12]) expect(await onBand(across(column, hour, 3))).toEqual(['lit']);
    const eleven = await boxOf(row(column, 11));
    await page.mouse.move(eleven.x + eleven.width / 2, eleven.y + eleven.height + 2);
    await expect(row(column, 11)).toHaveClass(/\blit\b/);
    for (const hour of [10, 11])
      expect(await onBand(acrossGapUnder(column, hour))).toEqual(['lit']);
    // The "+" of the range lit lies across the gap under it and the top of the hour after: that
    // hour is read at its bottom.
    const bottom = (await boxOf(row(column, 13))).height - 3;
    expect(await onBand(across(column, 13, bottom))).toEqual(['band']);
    for (const hour of [10, 12])
      await expectReadable(page, row(column, hour).locator('button.time'));

    await row(column, 14).locator('button.time').hover();
    expect(await onBand(acrossGapUnder(column, 12))).toEqual(['white']);
    for (const hour of [13, 14]) expect(await onBand(across(column, hour, 3))).toEqual(['lit']);
    expect(await onBand(acrossGapUnder(column, 13))).toEqual(['lit']);
    expect(await onBand(across(column, 12, 3))).toEqual(['band']);
  });
});

test.describe('fading as the dates’ calendar does', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  async function halfway(column: Locator, hour: number, act: () => Promise<void>): Promise<void> {
    await holdFades(row(column, hour).locator('button.time'), 0.5, act);
  }

  async function down(column: Locator, x: number, first: number, last: number): Promise<Rgb[]> {
    const read: Rgb[] = [];
    for (let hour = first; hour <= last; hour += 1) {
      read.push((await across(column, hour, 3))[x] ?? [0, 0, 0]);
      if (hour < last) read.push((await acrossGapUnder(column, hour))[x] ?? [0, 0, 0]);
    }
    return read;
  }

  test('a range released under the mouse lights with its gaps, which never come ahead of its hours', async ({
    page,
  }) => {
    await openTimes(page, { running: true });
    const column = columns(page).first();
    const colours = await inks(page);
    const x = (await bandOf(column, 9)).start + 3;
    const from = await boxOf(row(column, 10).locator('button.time'));
    const to = await boxOf(row(column, 12).locator('button.time'));
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await stillAll(page);

    await halfway(column, 11, async () => {
      await page.mouse.up();
      await expect(row(column, 11)).toHaveClass(/lit/);
    });

    // Under the hour held, the gap and the hours after it light together.
    const [, ...fading] = await down(column, x, 10, 12);
    const [first] = fading;
    if (!first) throw new Error('Nothing read');
    expect(near(first, colours.lit) || near(first, colours.white), 'caught halfway').toBe(false);
    for (const each of fading) expect(near(each, first), String(each)).toBe(true);
  });

  test('a range released keeps the outlines of its hours as their band comes: they are never bare', async ({
    page,
  }) => {
    await openTimes(page, { running: true });
    const column = columns(page).first();
    const colours = await inks(page);
    const band = await bandOf(column, 9);
    const from = await boxOf(row(column, 10).locator('button.time'));
    const to = await boxOf(row(column, 12).locator('button.time'));
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
    await stillAll(page);

    await holdFades(row(column, 11).locator('button.time'), 0, () => page.mouse.up());

    for (const [hour, outline] of [
      [11, 'band 2'],
      [12, 'lit 4'],
    ] as const) {
      const drawn = runs((await across(column, hour, 6)).slice(band.start, band.end + 1), colours);
      expect(drawn).toEqual([outline, expect.stringMatching(/^white \d+$/), outline]);
    }
  });

  // `fadesOnPress` counts at the first match: the hour has to be one that is `saved` only after the
  // press.
  const hoursWithSaved = (hour: number): string =>
    `.hours:has(> .row.saved:nth-child(${String(hour + 1)})) .row.saved`;

  test('an hour that a drag goes back from loses its outline at once', async ({ page }) => {
    await openTimes(page, { running: true });
    const column = columns(page).first();
    const time = (hour: number) => row(column, hour).locator('button.time');
    const to = async (hour: number, steps = 1): Promise<void> => {
      const { x, y, width, height } = await boxOf(time(hour));
      await page.mouse.move(x + width / 2, y + height / 2, { steps });
    };
    await to(10);
    await page.mouse.down();
    await to(13, 10);
    await expect(row(column, 12)).toHaveClass(/\bdrag-way\b/);

    await to(11);

    await expect(row(column, 12)).not.toHaveClass(/\bdrag-/);
    expect(await fadesOf(time(12))).not.toContain('box-shadow');
  });

  test('a range saved turns into its shadow at once: no piece of its band is left behind', async ({
    page,
  }) => {
    await openTimes(page, { running: true });
    const column = columns(page).first();
    await saveRange(page, column, 8, 10);
    await makeRange(page, column, 10, 12);
    await blur(page);
    await stillAll(page);

    const plus = row(column, 12).locator('button.save');
    expect(await fadesOnPress(plus, hoursWithSaved(11))).toBe(0);
  });

  test('a range taken away fades whole, its saved hours too', async ({ page }) => {
    await openTimes(page, { running: true });
    const column = columns(page).first();
    await saveRange(page, column, 10, 12);
    await makeRange(page, column, 12, 14);
    await blur(page);
    await stillAll(page);

    const last = row(column, 14).locator('button.time');
    expect(await fadesOnPress(last, hoursWithSaved(12))).toBeGreaterThan(0);
  });

  test('a range under the mouse lights whole at once, its gaps with its hours', async ({
    page,
  }) => {
    await openTimes(page, { running: true });
    const column = columns(page).first();
    await makeRange(page, column, 10, 12);
    await blur(page);
    const colours = await inks(page);
    const x = (await bandOf(column, 10)).start + 3;
    await stillAll(page);

    await halfway(column, 11, async () => {
      await row(column, 11).locator('button.time').hover();
      await expect(row(column, 11)).toHaveClass(/lit/);
    });

    const fading = await down(column, x, 10, 12);
    const [first] = fading;
    if (!first) throw new Error('Nothing read');
    expect(near(first, colours.lit) || near(first, colours.band), 'caught halfway').toBe(false);
    for (const each of fading) expect(near(each, first), String(each)).toBe(true);
  });
});
