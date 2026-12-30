import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectAccessible } from '../accessibility.js';
import { recordWhile } from './card-frames.js';
import { expectEveryStopShowsFocus } from './focus.js';
import { expectReadable, furthestApart } from './screen-colours.js';

/** What large words need (WCAG 1.4.3). */
const LARGE = 3;

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '¿Cuándo quedamos?' })).toBeVisible();
});

function toConnect(page: Page): Locator {
  return page.getByRole('link', { name: 'Conectar una IA' });
}

function phone(page: Page): boolean {
  return page.viewportSize()!.width < 650;
}

function tour(page: Page): Locator {
  return page.getByRole('region', { name: 'Un evento en cuatro pasos' });
}

function card(page: Page, step: number): Locator {
  // Not the copy of one that fades out over it.
  return page.locator(':not(.before) > app-demo-card').nth(step);
}

async function toStep(page: Page, step: number): Promise<void> {
  await tour(page).evaluate((section, step) => {
    const top = section.getBoundingClientRect().top + window.scrollY;
    // `HOLD` and `MOVE` of `tour-row.ts`, and some way into the hold.
    window.scrollTo(0, top + (step * (0.45 + 0.75) + 0.2) * window.innerHeight);
  }, step);
}

async function ribbons(page: Page): Promise<string[]> {
  return page
    .locator('app-waves-background svg.scene stop')
    .evaluateAll((stops) => stops.map((stop) => getComputedStyle(stop).stopColor));
}

function connecting(page: Page): Locator {
  return page.getByRole('region', { name: 'O pídeselo a tu IA' });
}

function chatGpt(page: Page): Locator {
  return page.getByRole('button', { name: 'Conectar con ChatGPT' });
}

function more(page: Page): Locator {
  return page.getByRole('link', { name: 'Cómo se conecta y qué puede hacer' });
}

function help(page: Page): Locator {
  return page.locator('#chatgpt-help');
}

async function toTheEnd(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
}

async function box(piece: Locator) {
  const found = await piece.boundingBox();
  if (!found) throw new Error(`${piece.toString()} is not drawn`);
  return found;
}

test("The app's own header and waves' button are not on the landing", async ({ page }) => {
  await expect(page.locator('app-header')).toHaveCount(0);
  await expect(page.locator('app-waves-background')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Animar el fondo' })).toHaveCount(0);
});

test('"Conectar una IA" leads to the last screen, under the account\'s corner, and gives it the focus', async ({
  page,
}) => {
  const url = page.url();
  await toConnect(page).click();

  await expect(connecting(page)).toBeFocused();
  expect(page.url()).toBe(`${url}#ia`);
  const signIn = await box(page.getByRole('link', { name: 'Entrar' }));
  const block = await box(connecting(page));
  expect(block.y).toBeGreaterThanOrEqual(signIn.y + signIn.height);
  expect(block.y).toBeLessThan(signIn.y + signIn.height + 60);
  await expect(page.getByRole('heading', { name: '¿Cuándo quedamos?' })).not.toBeInViewport();
});

test('"Cómo funciona" leads to where the first step plays, and gives the tour the focus', async ({
  page,
}) => {
  test.skip(phone(page), 'a phone has no room for it in the header');
  await page.getByRole('link', { name: 'Cómo funciona' }).click();

  await expect(tour(page)).toBeFocused();
  await expect(page.locator('app-step-pill').first()).toHaveText('Ponle nombre');
  const { y } = await box(tour(page));
  expect(y).toBeLessThanOrEqual(0);
  expect(y).toBeGreaterThan(-2);
});

test("Each step's card comes whole to the middle of the screen, under the tour's heading and its own pill", async ({
  page,
}) => {
  const { width, height } = page.viewportSize()!;
  const heading = tour(page).getByRole('heading', { name: 'Un evento en cuatro pasos' });
  const signIn = await box(page.getByRole('link', { name: 'Entrar' }));

  const asked = ['Ponle nombre', 'Propón los días', 'Afina las horas', 'Elige hasta cuándo votan'];
  for (const [step, asks] of asked.entries()) {
    await toStep(page, step);

    const pill = page.locator('app-step-pill').nth(step);
    await expect(pill).toHaveText(asks);
    const title = await box(heading);
    const name = await box(pill);
    const whole = await box(card(page, step));
    expect(title.x + title.width <= signIn.x || title.y >= signIn.y + signIn.height).toBe(true);
    expect(name.y).toBeGreaterThan(title.y + title.height);
    expect(whole.y).toBeGreaterThan(name.y + name.height);
    expect(whole.y + whole.height).toBeLessThanOrEqual(height);
    expect(whole.x).toBeGreaterThanOrEqual(0);
    expect(Math.abs(whole.x + whole.width / 2 - width / 2)).toBeLessThan(1);
  }
});

test('A tile turns around its own middle, as it does when it comes in', async ({ page }) => {
  for (const lens of await page.locator('app-card-lens').all()) {
    const middle = async () => {
      const { x, y, width, height } = await box(lens.locator('.rim'));
      return { x: x + width / 2, y: y + height / 2 };
    };
    const before = await middle();

    await lens.evaluate((element: HTMLElement) => {
      element.style.rotate = '40deg';
    });

    const after = await middle();
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
  }
});

test("With less motion a step's phrases pass one after another, its card in its place", async ({
  page,
}) => {
  const pill = page.locator('app-step-pill').nth(1);
  const place = async () => {
    const { x, y, width } = await box(card(page, 1));
    return [x, y, width].map(Math.round);
  };
  await toStep(page, 1);
  await expect(pill).toHaveText('Propón los días');
  const before = await place();

  await expect(pill).toHaveText('Arrastra para un rango');
  await expect(card(page, 1).locator('.save')).toBeVisible();
  expect(await place()).toEqual(before);

  await expect(pill).toHaveText('Guárdalo y solapa otro');
  await expect(card(page, 1).locator('.saved-ranges')).toBeVisible();
  expect(await place()).toEqual(before);
});

test('With less motion what a slide shows is all there as it fades in', async ({ page }) => {
  test.setTimeout(60_000);
  await toStep(page, 3);
  const late = () =>
    card(page, 3)
      .locator('app-create-done:not(.card-to-come) *, app-finish-form')
      .evaluateAll((parts) => parts.filter((part) => part.getAnimations().length > 0).length);
  const link = card(page, 3).locator('app-create-done:not(.card-to-come) .link');
  await expect(link).toHaveText(/\/vote\//, { timeout: 30_000 });
  expect(await late()).toBe(0);
  await expect(card(page, 3).locator('.note-toggle')).toBeVisible();
  expect(await late()).toBe(0);
});

test("The tour's pause is under each step's card, and not there before the tour", async ({
  page,
}) => {
  const pause = page.getByRole('button', { name: 'Pausar la demostración' });
  await expect(pause).toBeHidden();

  for (const step of [0, 1, 2, 3]) {
    await toStep(page, step);

    await expect(pause).toBeVisible();
    const { y } = await box(pause.locator('svg'));
    const { width, height } = await box(pause);
    const shown = await box(card(page, step));
    expect(y).toBeGreaterThanOrEqual(shown.y + shown.height - 1);
    expect(y + 24).toBeLessThanOrEqual(page.viewportSize()!.height);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
  }

  await pause.click();
  await expect(page.getByRole('button', { name: 'Reproducir la demostración' })).toBeVisible();
});

test('The four steps are across the screen before the page scrolls to them', async ({ page }) => {
  const { width } = page.viewportSize()!;
  await expect(page.locator('app-step-pill').first()).toHaveText('paso 1');

  const tiles = await page
    .locator('app-card-lens .plate')
    .evaluateAll((plates) =>
      plates.map((plate) => plate.getBoundingClientRect().toJSON() as DOMRect),
    );

  expect(tiles).toHaveLength(4);
  for (const [step, tile] of tiles.entries()) {
    const before = tiles[step - 1];
    expect(tile.left).toBeGreaterThan(before ? before.right : 0);
    expect(tile.right).toBeLessThan(width);
    expect(tile.height / tile.width).toBeCloseTo(1.29, 1);
  }
});

test('The background is sand, then green while the tour is on the screen, then sand again', async ({
  page,
}) => {
  await expect(page.locator('app-waves-background svg.scene g path').first()).toBeAttached();
  const sand = await ribbons(page);

  await toStep(page, 1);
  await expect.poll(() => ribbons(page)).not.toEqual(sand);
  await toTheEnd(page);

  await expect.poll(() => ribbons(page)).toEqual(sand);
});

test('The links of the header are on one line, at the side of the logo', async ({ page }) => {
  const logo = await box(page.locator('header .logo'));
  const links = await page.locator('header nav a:visible').all();

  expect(links).toHaveLength(phone(page) ? 1 : 2);
  for (const link of links) {
    const { x, y, height } = await box(link);
    expect(x).toBeGreaterThan(logo.x + logo.width);
    expect(Math.abs(y + height / 2 - (logo.y + logo.height / 2))).toBeLessThan(2);
    expect(height).toBeLessThan(30);
  }
});

test('The words of the header are drawn as thick as the line of the icon beside them', async ({
  page,
}) => {
  const line = await page
    .getByRole('link', { name: 'Entrar' })
    .locator('svg')
    .evaluate((icon) => parseFloat(getComputedStyle(icon).strokeWidth));

  const thickness = await toConnect(page).evaluate(async (link) => {
    const { fontFamily, fontSize, fontWeight } = getComputedStyle(link);
    // The stem of an "l" a thousand pixels tall, in the thousandths of its size.
    const font = `${fontWeight} 1000px ${fontFamily}`;
    await document.fonts.load(font, 'l');
    const drawing = new OffscreenCanvas(1000, 1000).getContext('2d')!;
    drawing.font = font;
    drawing.fillText('l', 200, 1000);
    const { data } = drawing.getImageData(0, 650, 1000, 1);
    const inked = data.filter((value, at) => at % 4 === 3 && value >= 128).length;
    return (inked / 1000) * parseFloat(fontSize);
  });

  expect(Math.abs(thickness - line)).toBeLessThan(0.05);
});

test('The logo and "Entrar" stay where they are as the page scrolls, over all that goes under them', async ({
  page,
}) => {
  const signIn = page.getByRole('link', { name: 'Entrar' });
  const logo = page.locator('header').getByRole('link', { name: 'qando' });
  const before = [await box(logo), await box(signIn)];

  await toTheEnd(page);
  expect([await box(logo), await box(signIn)]).toEqual(before);

  await toStep(page, 0);
  expect([await box(logo), await box(signIn)]).toEqual(before);
  await logo.click({ trial: true });
  await signIn.click({ trial: true });
});

test('Nothing shows behind the logo and "Entrar" as it goes by under them', async ({ page }) => {
  const shown = async (): Promise<string[]> => {
    const marks = page.locator('header .logo, app-account-corner .icon');
    const pictures: string[] = [];
    for (const mark of await marks.all()) {
      const clip = await box(mark);
      pictures.push((await page.screenshot({ clip })).toString('base64'));
    }
    return pictures;
  };
  const behind = [
    page.locator('main time'),
    page.locator('h1'),
    page.locator('.hero .lead').first(),
    tour(page).getByRole('heading', { name: 'Un evento en cuatro pasos' }),
    card(page, 3),
    page.locator('app-connect-block h2'),
    page.locator('app-connect-block .lead'),
    page.locator('app-connect-block .chat'),
  ];
  for (const piece of behind) {
    await piece.evaluate((element) => {
      const go = (by: number) => {
        window.scrollBy({ top: by, behavior: 'instant' });
      };
      // What is in the tour goes up with the page only once the tour ends.
      const tour = element.closest('section.tour');
      if (tour) go(tour.getBoundingClientRect().bottom - window.innerHeight);
      const { top, height } = element.getBoundingClientRect();
      go(top + height / 2 - 30);
    });
    await page.evaluate(
      () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
    );
    const pictures = await shown();
    await page.evaluate(() => (document.querySelector('main')!.style.visibility = 'hidden'));
    expect(pictures, String(piece)).toEqual(await shown());
    await page.evaluate(() => (document.querySelector('main')!.style.visibility = ''));
  }
});

test('What is under the corners before anything scrolls is drawn whole', async ({ page }) => {
  for (const step of [null, 0, 3]) {
    if (step !== null) await toStep(page, step);
    // Still, or a slide could change from one picture to the other.
    if (step === 0) await page.getByRole('button', { name: 'Pausar la demostración' }).click();
    const clip = { x: 0, y: 0, width: page.viewportSize()!.width, height: 110 };
    const drawn = await page.screenshot({ clip });

    const whole = await page.addStyleTag({ content: 'main * { mask-image: none !important }' });
    expect(drawn.equals(await page.screenshot({ clip })), `step ${step}`).toBe(true);
    await whole.evaluate((style: Element) => {
      style.remove();
    });
  }
});

test('The logo and "Entrar" are exactly where the wizard has them', async ({ page }) => {
  const { width, height } = page.viewportSize()!;
  // Each side of the width where the header changes, too.
  for (const at of [width, 320, 649, 650]) {
    await page.setViewportSize({ width: at, height });
    const places = async () => [
      await box(page.getByRole('img', { name: 'qando' })),
      await box(page.getByRole('link', { name: 'Entrar' }).locator('svg')),
    ];
    await page.goto('/new');
    const wizard = await places();

    await page.goto('/');
    expect(await places(), `${at} px`).toEqual(wizard);
  }
});

test('The way to the privacy page is as wide as its words', async ({ page }) => {
  const [link, words] = await page
    .getByRole('link', { name: 'Privacidad y condiciones' })
    .evaluate((link) => {
      const words = document.createRange();
      words.selectNodeContents(link);
      return [link, words].map((box) => box.getBoundingClientRect().width);
    });

  expect(link).toBeCloseTo(words!, 0);
});

test('The date and the time never stand on anything else', async ({ page }) => {
  const [start, end] = await page.locator('time').all();
  if (!start || !end) throw new Error('There are not two dates');
  const title = await box(page.getByRole('heading', { name: '¿Cuándo quedamos?' }));
  const shown = await box(start);
  expect(shown.y + shown.height).toBeLessThanOrEqual(title.y);

  await toTheEnd(page);

  const foot = await box(end);
  const privacy = await box(page.getByRole('link', { name: 'Privacidad y condiciones' }));
  const apart = foot.y + foot.height <= privacy.y || foot.x >= privacy.x + privacy.width;
  expect(apart).toBe(true);
});

test('On a phone on its side, the date and the time stay over the title', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });

  await expect(async () => {
    const date = await box(page.locator('.hero time'));
    const title = await box(page.getByRole('heading', { name: '¿Cuándo quedamos?' }));
    expect(date.y + date.height).toBeLessThan(title.y);
  }).toPass({ timeout: 2000 });
});

test('A signed-in browser opens the wizard, and the landing never shows', async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([{ name: 'qando.signed_in', value: '1', url: baseURL! }]);
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('app-landing-page')) sessionStorage.setItem('landing', 'shown');
    }).observe(document, { childList: true, subtree: true });
  });

  await page.goto('/');

  await expect(page.getByRole('textbox', { name: '¿Qué organizamos?' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/new');
  expect(await page.evaluate(() => sessionStorage.getItem('landing'))).toBeNull();
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  function firstScreen(page: Page): Promise<string[]> {
    return page.evaluate(async () => {
      await document.fonts.ready;
      const pieces = 'nav a, .hero > *, .hero a, #tour-title, app-step-pill, app-card-lens .rim';
      return [...document.querySelectorAll(pieces)].map((piece) => {
        const { x, y, width, height } = piece.getBoundingClientRect();
        const opacity = getComputedStyle(piece).opacity;
        // The minute may change between two readings, and the pill's width with it: its middle.
        const across = piece.matches('app-now-pill') ? [x + width / 2] : [x, width];
        return [...across, y, height].map(Math.round).join(' ') + ` at ${opacity}`;
      });
    });
  }

  test('The first screen comes in, and ends as it is with less motion', async ({ page }) => {
    const title = page.getByRole('heading', { name: '¿Cuándo quedamos?' });
    await expect(title.locator('.letter').first()).toBeAttached();
    await expect(
      page.locator('h1 .letter, :is(.top, .hero, app-tour) [appenters][style*="opacity"]'),
    ).toHaveCount(0);
    const cameIn = await firstScreen(page);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await expect(title).toBeVisible();
    await expect(page.locator('h1 .letter')).toHaveCount(0);

    await expect(async () => {
      expect(await firstScreen(page)).toEqual(cameIn);
    }).toPass();
  });

  test('The help for ChatGPT is over the example chat as it comes in', async ({ page }) => {
    await toConnect(page).click();
    await chatGpt(page).click();

    const open = help(page).getByRole('link', { name: 'Abrir ChatGPT' });
    await open.click({ trial: true, timeout: 1500 });
    await expect(page.locator('app-connect-block .letter').last()).toBeAttached();
  });

  test('The keyboard reaches what has not come in yet, which then does', async ({ page }) => {
    const claude = page.getByRole('link', { name: 'Conectar con Claude' });
    const opacity = (): Promise<string> =>
      claude.evaluate((link) => getComputedStyle(link.closest('.connect')!).opacity);
    expect(await opacity()).toBe('0');

    await claude.focus();

    await expect(claude).toBeFocused();
    await expect.poll(opacity).toBe('1');
  });

  test('Gone back to the end of the page, all is in its place at once', async ({ page }) => {
    const closing = page.getByRole('heading', { name: 'Pon fecha a tu próximo plan' });
    const opacity = (): Promise<string> =>
      closing.evaluate((heading) => getComputedStyle(heading).opacity);
    const privacy = page.getByRole('link', { name: 'Privacidad y condiciones' });
    await privacy.scrollIntoViewIfNeeded();
    await expect.poll(opacity).toBe('1');
    await privacy.click();
    await expect(page).toHaveURL(/privacy/);

    await page.goBack();
    await closing.waitFor();

    expect(await opacity()).toBe('1');
    await expect(page.locator('app-connect-block .letter')).toHaveCount(0);
  });

  test('Gone back to further down the page, all is in its place at once', async ({ page }) => {
    await toStep(page, 1);
    await expect(page.locator('app-demo-card').nth(1)).toBeVisible();
    await page.getByRole('link', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/sign-in/);

    await page.goBack();
    await expect(page.locator('app-landing-page')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);

    await expect(
      page.locator('app-tour [style*="opacity: 0;"]:is(app-card-lens, app-step-pill, h2)'),
    ).toHaveCount(0, { timeout: 500 });
  });

  test('The days play on the calendar, again and again, their card always in its place', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const days = card(page, 1);
    const times = days.locator('app-switch input');
    await toStep(page, 1);

    await expect(times).toBeChecked({ timeout: 30_000 });
    await expect(days.locator('.day.marked')).toHaveCount(6);
    await expect(days.locator('.pill-view')).toHaveCount(1);
    const { y } = await box(days);

    await expect(days.locator('.day.marked')).toHaveCount(0);
    expect((await box(days)).y).toBe(y);
  });

  for (const { what, step, phrases } of [
    {
      what: 'step of the days',
      step: 1,
      phrases: [
        'Propón los días',
        'Arrastra para un rango',
        'Guárdalo y solapa otro',
        'Añade horas si quieres',
        'Propón los días',
      ],
    },
    {
      what: 'last step',
      step: 3,
      phrases: [
        'Elige hasta cuándo votan',
        'Elige agilidad o control',
        'Añade un comentario',
        'Pon tu email',
        'Comparte el enlace',
      ],
    },
  ]) {
    test(`The ${what} says on its pill what the hand does, in words that the screen has room for`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      const { width } = page.viewportSize()!;
      await toStep(page, step);
      const pill = page.locator('app-step-pill').nth(step);
      for (const phrase of phrases) {
        await expect(pill).toHaveText(phrase, { timeout: 20_000 });
        await expect
          .poll(() => pill.locator('.text').evaluate((text) => text.scrollWidth - text.clientWidth))
          .toBeLessThanOrEqual(0);
        const { x, width: wide } = await box(pill);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + wide).toBeLessThanOrEqual(width);
      }
    });
  }

  test('The hand chooses another day in the list, and nothing that the list covers', async ({
    page,
  }) => {
    const last = card(page, 3);
    const day = last.locator('.day select');
    const suggested = await day.inputValue();
    await toStep(page, 3);

    await expect(last.locator('.days')).toBeVisible();
    await expect(last.locator('.days')).toHaveCount(0);
    await expect(day).not.toHaveValue(suggested);
    await expect(last.locator('app-voter-identity-field .asks .shown')).toHaveText(
      'Escriben su nombre y votan.',
    );
  });

  test.describe('with a finger', () => {
    test.use({ hasTouch: true });

    for (const { what, step, box, parts } of [
      { what: 'days', step: 1, box: '.under-calendar', parts: '.under-calendar > *' },
      { what: 'hours', step: 2, box: '.strip', parts: '.strip > .column' },
    ]) {
      test(`On a phone the ${what} play on a card as tall as what it shows, always drawn as large`, async ({
        page,
      }) => {
        test.skip(!phone(page), 'on a larger screen it has room to grow');
        test.setTimeout(60_000);
        const playing = card(page, step);
        await toStep(page, step);
        await expect(playing.locator('.marked')).toHaveCount(1);

        // Every frame from before the first thing is saved until what is saved has come in.
        const frames = await playing.evaluate(
          (shown: HTMLElement, [box, parts]) =>
            new Promise<{ spare: number; width: number; height: number }[]>((resolve) => {
              const seen: { spare: number; width: number; height: number }[] = [];
              let savedAt = Infinity;
              const bottom = (piece: Element): number => piece.getBoundingClientRect().bottom;
              const frame = (now: number): void => {
                const { width, height } = shown.getBoundingClientRect();
                const pieces = [...shown.querySelectorAll(parts)].map(bottom);
                const spare = bottom(shown.querySelector(box)!) - Math.max(...pieces);
                seen.push({ spare, width, height });
                if (savedAt === Infinity && shown.querySelector('.pill-view')) savedAt = now;
                if (now - savedAt > 800) resolve(seen);
                else requestAnimationFrame(frame);
              };
              // Once the bounce it comes into focus with is over.
              setTimeout(() => requestAnimationFrame(frame), 1500);
            }),
          [box, parts] as const,
        );

        expect(Math.max(...frames.map(({ spare }) => spare))).toBeLessThanOrEqual(1);
        const widths = frames.map(({ width }) => width);
        expect(Math.max(...widths) / Math.min(...widths)).toBeLessThan(1.01);
        expect(frames.at(-1)!.height).toBeGreaterThan(frames[0]!.height + 20);
      });
    }

    test('"Horario" is in the middle of the card of the days, in the row of the "+"', async ({
      page,
      isMobile,
    }) => {
      test.skip(!isMobile, 'a computer has a mouse');
      const days = card(page, 1);
      await toStep(page, 1);
      await expect(days.locator('.day.marked')).toHaveCount(6, { timeout: 20_000 });

      const {
        card: whole,
        times,
        plus,
      } = await days.evaluate((shown) => {
        const middle = (selector: string) => {
          const { x, y, width, height } = shown.querySelector(selector)!.getBoundingClientRect();
          return { x: x + width / 2, y: y + height / 2 };
        };
        return { card: middle('.face'), times: middle('app-switch'), plus: middle('.adder') };
      });
      expect(Math.abs(times.x - whole.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(times.y - plus.y)).toBeLessThanOrEqual(1);
    });
  });

  test('The hours play on their columns, their card always as tall', async ({ page }) => {
    test.setTimeout(90_000);
    const hours = card(page, 2);
    const height = () => hours.evaluate(({ offsetHeight }: HTMLElement) => offsetHeight);
    await toStep(page, 2);
    await expect(hours.locator('.row.marked')).toHaveCount(1);
    const before = await height();

    const pills = hours.locator('.pill-view .visually-hidden');
    await expect(pills).toHaveText([/10:00.*13:00/, /12:00/, /13:30.*16:00/], { timeout: 60_000 });
    await expect(hours.locator('.row.marked:not(.edited)')).toHaveCount(7);
    expect(await height()).toBe(before);
  });

  test("The last step is filled in and sent, as large all along, and its link copied without the visitor's clipboard", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.evaluate(() => navigator.clipboard.writeText('the visitor'));
    const last = card(page, 3);
    const width = async () => (await box(last.locator('.face'))).width;
    await toStep(page, 3);

    await expect(last.locator('[data-field="note"]')).toHaveText('¡Puntuales, por favor!', {
      timeout: 30_000,
    });
    const large = await width();
    await expect(last.locator('[data-field="email"]')).toHaveText('marta@example.com');
    await expect(last.getByText('Enlace copiado')).toBeVisible();
    expect(Math.abs((await width()) / large - 1)).toBeLessThan(0.02);

    const copied = last.getByText('Enlace copiado');
    await last
      .locator('.toast')
      .evaluate((notice) => Promise.all(notice.getAnimations().map(({ finished }) => finished)));
    const whole = await box(last.locator('app-create-done:not(.card-to-come)'));
    const toast = await box(copied);
    expect(toast.y + toast.height).toBeGreaterThan(whole.y + whole.height);
    expect(toast.y + toast.height).toBeLessThan(page.viewportSize()!.height);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('the visitor');

    await expect(last.locator('.note-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(Math.abs((await width()) / large - 1)).toBeLessThan(0.02);
  });

  test('Gone back to the first screen once the last step is sent, its tile fades out what it showed, still and whole', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const last = card(page, 3);
    await toStep(page, 3);
    await expect(last.getByText('Enlace copiado')).toBeVisible({ timeout: 40_000 });

    const seen = await last.evaluate(async (playing) => {
      const tile = playing.closest('app-card-lens')!;
      const frame = () => new Promise((drawn) => requestAnimationFrame(drawn));
      const copied = () => tile.querySelector('.before app-create-done:not(.card-to-come) .link');
      window.scrollTo(0, 0);
      while (copied() === null) await frame();
      const all: { x: number; y: number; opacity: string }[] = [];
      for (let link = copied(); link !== null; link = copied()) {
        const { x, y } = link.getBoundingClientRect();
        const { left, top } = tile.getBoundingClientRect();
        all.push({ x: x - left, y: y - top, opacity: getComputedStyle(link).opacity });
        await frame();
      }
      return all;
    });

    expect(seen.length).toBeGreaterThan(10);
    for (const { x, y, opacity } of seen) {
      expect(Math.abs(x - seen[0]!.x)).toBeLessThan(2);
      expect(Math.abs(y - seen[0]!.y)).toBeLessThan(2);
      expect(opacity).toBe('1');
    }
  });

  test('Nothing of the last step is left at the end of the page', async ({ page }) => {
    const last = page.locator('.step > div').last();
    await toStep(page, 3);
    await expect(last).toHaveCSS('opacity', '1');

    await toTheEnd(page);

    await expect(last).toHaveCSS('opacity', '0');
  });

  test('The last step is drawn from the start as large as with its note unfolded', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const last = card(page, 3);
    await toStep(page, 3);
    // By then it has grown for its turn.
    await expect(last.locator('.days')).toBeVisible();

    const widths = await last.locator('.face').evaluate(async (playing) => {
      const drawn: number[] = [];
      const frame = async () => {
        await new Promise((next) => requestAnimationFrame(next));
        drawn.push(playing.getBoundingClientRect().width);
      };
      while (playing.querySelector('[data-field="note"]') === null) await frame();
      for (let frames = 0; frames < 60; frames++) await frame();
      return { least: Math.min(...drawn), most: Math.max(...drawn) };
    });
    expect(widths.most / widths.least - 1).toBeLessThan(0.02);
  });

  test('The last step and its "¡Hecho!" take turns on a card that is always there, the words of one gone as those of the other come', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const last = card(page, 3);
    await toStep(page, 3);
    const email = last.locator('[data-field="email"]');
    await expect(email).toHaveText('marta@example.com', { timeout: 40_000 });

    const { bare, blank, mixed } = await last.evaluate(async (playing) => {
      const frame = () => new Promise((drawn) => requestAnimationFrame(drawn));
      const tile = playing.closest('app-card-lens')!;
      const seen = (words: string) =>
        Math.max(
          0,
          ...[...tile.querySelectorAll(words)].map((shown) => {
            let opacity = 1;
            for (let at: Element | null = shown; at !== tile && at; at = at.parentElement) {
              opacity *= Number(getComputedStyle(at).opacity);
            }
            return opacity;
          }),
        );
      const form = () => playing.querySelector('.note-toggle') !== null;
      const drawn: { bare: boolean; blank: boolean; mixed: number }[] = [];
      const until = async (there: boolean) => {
        for (let after = 0; after < 60; after += form() === there ? 1 : 0) {
          const done = playing.querySelector('app-create-done:not(.card-to-come)');
          const words = [seen('.note-toggle'), seen('app-create-done:not(.card-to-come) .title')];
          drawn.push({
            bare: done !== null && getComputedStyle(done).opacity !== '1',
            blank: Math.max(...words) < 0.05,
            mixed: Math.min(...words),
          });
          await frame();
        }
      };
      await until(false);
      await until(true);
      return {
        bare: drawn.some(({ bare }) => bare),
        blank: drawn.some(({ blank }) => blank),
        mixed: Math.max(...drawn.map(({ mixed }) => mixed)),
      };
    });

    expect(bare).toBe(false);
    expect(blank).toBe(false);
    expect(mixed).toBeLessThan(0.3);
  });

  test('The hours fade where they were as their card turns into a tile again', async ({ page }) => {
    const hours = card(page, 2);
    await toStep(page, 2);
    // At rest the one marked is on another column.
    await expect(hours.locator('.column').first().locator('.row.marked')).toHaveCount(1);
    const scrolled = await hours
      .locator('.hours')
      .first()
      .evaluate(({ scrollTop }) => scrollTop);
    expect(scrolled).toBeGreaterThan(0);

    const copied = await hours.evaluateHandle((playing) => {
      const tile = playing.closest('app-card-lens')!;
      return () => tile.querySelector('.before .hours')?.scrollTop ?? null;
    });
    const fading = await recordWhile(copied, () => toStep(page, 3), 1000);

    expect(fading.find((top) => top !== null)).toBe(scrolled);
  });

  for (const { step, range } of [
    { step: 1, range: 'days' },
    { step: 2, range: 'hours' },
  ]) {
    test(`A range of ${range} stays lit from when the hand is on it until it is saved`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await toStep(page, step);

      const dimmed = await card(page, step).evaluate(async (playing) => {
        const frame = () => new Promise((drawn) => requestAnimationFrame(drawn));
        const lit = () => playing.querySelector('.save.offered') !== null;
        while (!lit()) await frame();
        let frames = 0;
        while (playing.querySelector('.day.saved, .row.saved') === null) {
          if (!lit()) frames += 1;
          await frame();
        }
        return frames;
      });
      expect(dimmed).toBe(0);
    });
  }

  for (const words of ['¿Cuándo quedamos?', 'O pídeselo a tu IA']) {
    test(`The waves move under the pointer on "${words}"`, async ({ page }) => {
      const waves = page.locator('app-waves-background svg.scene path');
      await expect(waves.first()).toBeAttached();
      const heading = page.getByRole('heading', { name: words });
      await heading.scrollIntoViewIfNeeded();
      const drawing = () =>
        waves.evaluateAll((paths) => paths.map((path) => path.getAttribute('d')).join());
      const still = await drawing();

      await heading.hover();
      await heading.hover({ position: { x: 4, y: 4 } });

      await expect.poll(drawing).not.toBe(still);
    });
  }
});

test('The first step’s field and the chat are in the middle of their cards, from top to bottom', async ({
  page,
}) => {
  // Once the card that opens is at rest.
  const expectCentred = (whole: Locator, first: Locator, last: Locator) =>
    expect(async () => {
      const [outer, top, bottom] = [await box(whole), await box(first), await box(last)];
      const over = top.y - outer.y;
      const under = outer.y + outer.height - (bottom.y + bottom.height);
      expect(over).toBeGreaterThan(60);
      expect(Math.abs(over - under)).toBeLessThan(1);
    }).toPass();
  await toStep(page, 0);
  const field = card(page, 0).locator('.field');
  await expectCentred(card(page, 0).locator('.face'), field, field);

  await toConnect(page).click();
  const bubbles = connecting(page).locator('.bubble');
  await expectCentred(connecting(page).locator('.chat'), bubbles.first(), bubbles.last());
});

test('The help for ChatGPT comes whole over what follows, and stays while its words are pressed', async ({
  page,
}) => {
  await toConnect(page).click();
  await chatGpt(page).click();

  await expect(page.getByRole('button', { name: 'Copiada' })).toBeVisible();
  const address = help(page).locator('code');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    await address.textContent(),
  );
  // Scrolled to and pressed: anything over it would take the press.
  await address.click();
  await expect(help(page)).toBeVisible();
  await help(page).getByRole('link', { name: 'Abrir ChatGPT' }).click({ trial: true });

  await connecting(page).getByRole('heading').click();
  await expect(help(page)).toHaveCount(0);
});

test('With the help for ChatGPT open, the link it covers neither shows nor is pressed, until the keyboard reaches it', async ({
  page,
}) => {
  await chatGpt(page).click();
  await expect(help(page)).toBeVisible();
  await expect(more(page)).toHaveCSS('opacity', '0');
  await more(page).scrollIntoViewIfNeeded();
  const { x, y, width, height } = await box(more(page));
  const pressed = await page.evaluate(
    ([across, down]) => document.elementFromPoint(across!, down!)?.closest('[id]')?.id,
    [x + width / 2, y + height / 2],
  );
  expect(pressed).toBe('chatgpt-help');

  await help(page).getByRole('link', { name: 'Abrir ChatGPT' }).focus();
  await page.keyboard.press('Tab');

  await expect(more(page)).toBeFocused();
  await expect(help(page)).toHaveCount(0);
  await expect(more(page)).toHaveCSS('opacity', '1');
});

test('The landing is used with the keyboard alone, every stop showing the focus', async ({
  page,
}) => {
  expect(await expectEveryStopShowsFocus(page)).toEqual([
    'qando',
    ...(phone(page) ? [] : ['Cómo funciona']),
    'Conectar una IA',
    'Entrar',
    'Crear un evento',
    'Conectar con Claude',
    'Conectar con ChatGPT',
    'Cómo se conecta y qué puede hacer',
    'Crear un evento',
    'Privacidad y condiciones',
  ]);
});

for (const [width, height] of [
  [1024, 768],
  [1280, 800],
  [1440, 900],
] as const) {
  test(`The last screen is whole, from under the corners to the foot, at ${width} × ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await toTheEnd(page);

    const { y } = await box(connecting(page));
    expect(y).toBeGreaterThan(59);
  });
}

test('The help for ChatGPT is drawn whole on a short window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await toConnect(page).click();
  await chatGpt(page).click();
  await expect(page.getByRole('button', { name: 'Copiada' })).toBeVisible();
  await toTheEnd(page);
  const { x, y, width, height } = await box(help(page));
  // Within its round corners, which show what is under it, and whole pixels.
  const clip = { x: x + 30, y: y + 2, width: width - 60, height: height - 4 };
  const drawn = await page.screenshot({ clip });

  await page.addStyleTag({
    content: 'main * { mask-image: none !important } footer { visibility: hidden }',
  });

  // A mask that hides nothing still rounds a colour otherwise here and there.
  expect(await furthestApart(page, drawn, await page.screenshot({ clip }))).toBeLessThan(4);
});

test('Back with the keyboard, no stop is under the corners, where it would not be drawn', async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 800 });
  const block = connecting(page);
  await page.getByRole('link', { name: 'Crear un evento' }).last().focus();

  const claude = block.getByRole('link', { name: 'Conectar con Claude' });
  for (const stop of [more(page), chatGpt(page), claude]) {
    // Only its top is out of the window: one wholly out, the browser brings to the middle.
    await stop.evaluate((element) => {
      const top = element.getBoundingClientRect().top + 10;
      window.scrollBy({ top, behavior: 'instant' });
    });
    await page.keyboard.press('Shift+Tab');
    await expect(stop).toBeFocused();
    // The browser scrolls by whole pixels.
    expect((await box(stop)).y).toBeGreaterThan(59);
  }
});

test('The help for ChatGPT is reached right after its button, and Escape puts it away', async ({
  page,
}) => {
  await chatGpt(page).focus();
  await page.keyboard.press('Enter');
  await expect(help(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(help(page).getByRole('button')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(help(page).getByRole('link', { name: 'Abrir ChatGPT' })).toBeFocused();

  await page.keyboard.press('Escape');

  await expect(help(page)).toHaveCount(0);
  await expect(chatGpt(page)).toBeFocused();
});

test('The landing passes axe, with the help for ChatGPT too', async ({ page }) => {
  await expectAccessible(page);
  await chatGpt(page).click();
  await expect(page.getByRole('button', { name: 'Copiada' })).toBeVisible();
  await expectAccessible(page);
});

test('The words on the drawing read at 4.5:1 on every colour behind them, on the first screen, along the tour and on the last', async ({
  page,
}) => {
  await expect(page.locator('app-waves-background svg.scene g path').first()).toBeAttached();
  const heading = (name: string) => page.getByRole('heading', { name });
  const pieces: [Locator, number][] = [
    [toConnect(page), 4.5],
    [page.getByRole('link', { name: 'Entrar' }), 4.5],
    [heading('¿Cuándo quedamos?'), LARGE],
    [page.locator('.hero .lead').first(), 4.5],
    [page.locator('.hero .lead').last(), 4.5],
    [page.locator('.hint'), 4.5],
  ];
  for (const [words, ratio] of pieces) await expectReadable(page, words, ratio);

  for (const step of [0, 3]) {
    await toStep(page, step);
    await expect(page.locator('app-step-pill.asking')).toHaveCount(1);
    await expectReadable(page, tour(page).getByRole('heading').first(), LARGE);
  }

  await toTheEnd(page);
  const last: [Locator, number][] = [
    [heading('Pon fecha a tu próximo plan'), LARGE],
    [page.getByRole('link', { name: 'Privacidad y condiciones' }), 4.5],
    [connecting(page).locator('.lead'), 4.5],
    [more(page), 4.5],
    [heading('O pídeselo a tu IA'), LARGE],
  ];
  for (const [words, ratio] of last) {
    await words.scrollIntoViewIfNeeded();
    await expectReadable(page, words, ratio);
  }
});
