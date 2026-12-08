import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The colours of the screenshot's pixels inside a box, each as `rgb(r, g, b)`: what is drawn, not
 * what the styles say.
 */
export async function coloursIn(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<string[]> {
  const shot = await page.screenshot({ clip: box });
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
    const colours = new Set<string>();
    for (let index = 0; index < data.length; index += 4) {
      colours.add(`rgb(${data.slice(index, index + 3).join(', ')})`);
    }
    return [...colours];
  }, shot.toString('base64'));
}

/** WCAG's contrast ratio of two opaque colours as the browser computes them, `rgb(…)`. */
export function contrast(first: string, second: string): number {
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

/**
 * What a piece of text is drawn on: the colours under its words, its words and those of the
 * elements inside it hidden, whatever colour each has of its own.
 */
async function coloursBehind(page: Page, words: Locator): Promise<string[]> {
  const box = await words.evaluate((element: HTMLElement) => {
    for (const piece of [element, ...element.querySelectorAll<HTMLElement | SVGElement>('*')]) {
      piece.style.color = 'transparent';
    }
    const range = document.createRange();
    range.selectNodeContents(element);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });
  const colours = await coloursIn(page, box);
  await words.evaluate((element: HTMLElement) => {
    for (const piece of [element, ...element.querySelectorAll<HTMLElement | SVGElement>('*')]) {
      piece.style.color = '';
    }
  });
  return colours;
}

/** `ink`, translucent or not, as the screen shows it on the opaque `behind`. */
function laidOn(ink: string, behind: string): string {
  const [red = 0, green = 0, blue = 0, alpha = 1] = (ink.match(/[\d.]+/g) ?? []).map(Number);
  const under = (behind.match(/\d+/g) ?? []).map(Number);
  const shown = [red, green, blue].map((channel, index) =>
    Math.round(channel * alpha + (under[index] ?? 0) * (1 - alpha)),
  );
  return `rgb(${shown.join(', ')})`;
}

/**
 * Fails unless each colour the words are drawn in (theirs, and that of every element inside them
 * holding text of its own) reaches `ratio` on every colour the screen shows under them.
 */
export async function expectReadable(page: Page, words: Locator, ratio = 4.5): Promise<void> {
  await expect(words).toBeVisible();
  const inks = await words.evaluate((element) => [
    ...new Set(
      [element, ...element.querySelectorAll('*')]
        .filter(
          (piece) =>
            piece === element ||
            [...piece.childNodes].some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
            ),
        )
        .map((piece) => getComputedStyle(piece).color),
    ),
  ]);
  for (const behind of await coloursBehind(page, words)) {
    for (const ink of inks) {
      const shown = laidOn(ink, behind);
      expect(contrast(shown, behind), `${ink} on ${behind}`).toBeGreaterThanOrEqual(ratio);
    }
  }
}
