// The drawing behind every page (green waves on cream paper), as the browser shows it: it fills
// the screen, stays still while the page scrolls and, with a mouse, starts paused and can be
// started, by a button that is not shown while it would touch a card. The API is answered here,
// so these run against any URL.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { currentStep } from '../steps/step-card.js';
import { coloursIn } from './screen-colours.js';

// With motion: it watches the waves and their button, which reduced motion leaves out.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** Waits until the drawing's waves are drawn. */
async function drawn(page: Page): Promise<void> {
  await expect(page.locator('app-waves-background svg.scene g path').first()).toBeAttached();
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'layout phone', 'once, with the phone');
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: null }));
});

/** WCAG's contrast ratio of two opaque colours as the browser computes them, `rgb(…)`. */
function contrast(first: string, second: string): number {
  const [lighter = 0, darker = 0] = [first, second]
    .map((colour) => {
      const [red = 0, green = 0, blue = 0] = (colour.match(/\d+/g) ?? []).map((channel) => {
        const value = Number(channel) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** What a piece of text is drawn on: the colours under its words, the words hidden. */
async function coloursBehind(page: Page, words: Locator): Promise<string[]> {
  const box = await words.evaluate((element: HTMLElement) => {
    element.style.color = 'transparent';
    const range = document.createRange();
    range.selectNodeContents(element);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });
  const colours = await coloursIn(page, box);
  await words.evaluate((element: HTMLElement) => {
    element.style.color = '';
  });
  return colours;
}

/** Each piece of text reads at 4.5:1 on every colour the drawing shows behind it. */
async function expectReadableOnTheDrawing(page: Page, words: Locator[]): Promise<void> {
  for (const piece of words) {
    await expect(piece).toBeVisible();
    // Once its card has arrived: while the card fades in, the drawing shows through it.
    await expect(page.locator('.arriving')).toHaveCount(0);
    const text = await piece.evaluate((element) => getComputedStyle(element).color);
    for (const behind of await coloursBehind(page, piece)) {
      expect(contrast(text, behind), `${text} on ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
  }
}

// Upright, on their side and wide: where the drawing's waves fall behind the words and the spinner
// changes with the screen's shape.
const textScreens = [
  { width: 375, height: 740 },
  { width: 844, height: 390 },
  { width: 740, height: 360 },
  { width: 667, height: 375 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

for (const screen of textScreens) {
  test.describe(`at ${screen.width}×${screen.height}`, () => {
    test.use({ viewport: screen });

    test(`At ${screen.width}×${screen.height}, the words of a page being built read at 4.5:1 on every colour behind them`, async ({
      page,
    }) => {
      await page.route('**/api/auth/session', (route) =>
        route.fulfill({ json: { name: 'Ana', email: 'ana@example.com' } }),
      );
      // "Perfil" is still a page being built.
      await page.goto('/profile');
      await drawn(page);
      await expectReadableOnTheDrawing(page, [
        page.getByRole('heading', { name: 'Perfil' }),
        page.getByText('Esta página está en construcción.'),
      ]);
    });

    test(`At ${screen.width}×${screen.height}, a page loading shows its spinner alone on the drawing, its arc at 3:1 on every colour behind it`, async ({
      page,
    }) => {
      // The voting page's event never arrives, so it stays on "loading".
      await page.route('**/api/public/events/**', () => undefined);
      await page.goto(`/vote/${'k'.repeat(22)}`);
      await drawn(page);
      const loading = page.locator('app-loading-state');
      const spinner = loading.locator('.spinner');
      await expect(spinner).toBeVisible();
      // Once it has faded in: meanwhile the drawing shows through it.
      await expect(page.locator('.arriving')).toHaveCount(0);
      // Its words are heard, not seen.
      await expect(loading.getByRole('status')).toHaveText('Cargando…');

      // Nothing but the spinner is drawn: with it hidden, the screen is the same as with the
      // whole loading state hidden (no card, no words).
      const hidden = async (element: Locator): Promise<Buffer> => {
        await element.evaluate((node: HTMLElement) => {
          node.style.visibility = 'hidden';
        });
        const shot = await page.screenshot();
        await element.evaluate((node: HTMLElement) => {
          node.style.visibility = '';
        });
        return shot;
      };
      expect((await hidden(spinner)).equals(await hidden(loading))).toBe(true);

      // Its ring a shade of whatever lies behind it.
      expect(await spinner.evaluate((element) => getComputedStyle(element).borderRightColor)).toBe(
        'rgba(0, 0, 0, 0.12)',
      );
      const arc = await spinner.evaluate((element) => getComputedStyle(element).borderTopColor);
      const box = await spinner.boundingBox();
      if (!box) throw new Error('No spinner drawn');
      await spinner.evaluate((node: HTMLElement) => {
        node.style.visibility = 'hidden';
      });
      for (const behind of await coloursIn(page, box)) {
        expect(contrast(arc, behind), `${arc} on ${behind}`).toBeGreaterThanOrEqual(3);
      }
    });
  });
}

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('A page loading shows its spinner still, its arc fading into its ring and back, so that it is seen to be working', async ({
    page,
  }) => {
    await page.route('**/api/public/events/**', () => undefined);
    await page.goto(`/vote/${'k'.repeat(22)}`);
    const spinner = page.locator('app-loading-state .spinner');
    await expect(spinner).toBeVisible();
    /** How much of the arc is drawn: its colour's opacity, 1 when written `rgb(…)`. */
    const arc = () =>
      spinner.evaluate((element) => {
        const [, , , alpha = '1'] = getComputedStyle(element).borderTopColor.match(/[\d.]+/g) ?? [];
        return Number(alpha);
      });
    const turned = () => spinner.evaluate((element) => getComputedStyle(element).transform);
    // Looked at often: it is strongest and faintest only for a moment of each cycle.
    const often = { intervals: [50] };
    await expect.poll(arc, often).toBeLessThan(0.5);
    expect(await turned()).toBe('none');
    await expect.poll(arc, often).toBeGreaterThan(0.9);
    expect(await turned()).toBe('none');
  });
});

test.describe('on a laptop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("Until the drawing is drawn, the page shows its paper's colour", async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('app-waves-background .drawing')).toHaveCSS(
      'background-color',
      'rgb(235, 232, 218)',
    );
  });

  test('The drawing is as tall as the window', async ({ page }) => {
    await page.goto('/');
    await drawn(page);
    const box = await page.locator('app-waves-background .drawing').boundingBox();
    expect(box?.height).toBe(await page.evaluate(() => window.innerHeight));
  });

  test('With a mouse, a button in the lower left corner starts the waves and pauses them', async ({
    page,
  }) => {
    await page.goto('/');
    await drawn(page);
    const button = page.locator('app-waves-background button.motion');
    await expect(button).toBeVisible();
    await expect(button).toHaveAccessibleName('Animar el fondo');
    // From the drawing's corner, inside the room the page keeps for its scrollbars.
    const box = await button.boundingBox();
    const drawing = await page.locator('app-waves-background .drawing').boundingBox();
    expect((box?.x ?? 0) - (drawing?.x ?? 0)).toBe(20);
    expect(800 - (box?.y ?? 0) - (box?.height ?? 0)).toBe(20);
    await button.click();
    await expect(button).toHaveAccessibleName('Pausar la animación del fondo');
    await button.click();
    await expect(button).toHaveAccessibleName('Animar el fondo');
  });

  test('The button goes while the window is so narrow that it would touch the card, and is back once it has room', async ({
    page,
  }) => {
    // A short window: the wizard's card reaches the screen's bottom.
    const height = 300;
    await page.setViewportSize({ width: 1280, height });
    await page.goto('/');
    await drawn(page);
    const button = page.locator('app-waves-background button.motion');
    const card = currentStep(page);
    await expect(card).toBeVisible();
    /** How far the button's box and the card's reach into each other, across and down. */
    const overlap = async (): Promise<{ across: number; down: number }> => {
      const [b, c] = [await button.boundingBox(), await card.boundingBox()];
      if (!b || !c) throw new Error('Not drawn');
      return {
        across: Math.min(b.x + b.width, c.x + c.width) - Math.max(b.x, c.x),
        down: Math.min(b.y + b.height, c.y + c.height) - Math.max(b.y, c.y),
      };
    };
    /**
     * Apart, the button is shown; reaching into the card past its rounded corner (24 px), not.
     * Within the corner the card's curve decides, which the boxes do not tell.
     */
    const expectShownAsTheCardLets = async (): Promise<boolean> => {
      const { across, down } = await overlap();
      if (across <= 0 || down <= 0) {
        await expect(button).toBeVisible();
        return false;
      }
      if (across > 24 || down > 24) {
        await expect(button).toBeHidden();
        return true;
      }
      return false;
    };

    expect(await expectShownAsTheCardLets()).toBe(false);
    let touched = false;
    for (let width = 1260; width >= 360; width -= 20) {
      await page.setViewportSize({ width, height });
      touched = (await expectShownAsTheCardLets()) || touched;
    }
    expect(touched).toBe(true);
    for (let width = 380; width <= 1280; width += 20) {
      await page.setViewportSize({ width, height });
      await expectShownAsTheCardLets();
    }
    await expect(button).toBeVisible();
  });

  test('The drawing stays still while the page scrolls', async ({ page }) => {
    await page.goto('/');
    await drawn(page);
    // A page long enough to scroll; the strip at the left edge shows only the drawing.
    await page.evaluate(() => {
      document.body.style.paddingBottom = '3000px';
    });
    const strip = (y: number) => page.screenshot({ clip: { x: 0, y, width: 80, height: 200 } });
    const top = await strip(150);
    // The drawing changes down the screen (a flat colour would pass the stillness check alone).
    expect(top.equals(await strip(550))).toBe(false);

    await page.evaluate(() => {
      window.scrollTo(0, 600);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
    expect((await strip(150)).equals(top)).toBe(true);
  });
});
