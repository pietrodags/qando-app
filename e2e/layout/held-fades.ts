import { expect, type ElementHandle, type Locator, type Page } from '@playwright/test';

/** Once the element fades, holds every fade of the page at a share of its way. */
export async function holdFades(element: Locator, share: number): Promise<void> {
  await element.evaluate(async (fading, at) => {
    while (fading.getAnimations().length === 0) {
      await new Promise((frame) => requestAnimationFrame(frame));
    }
    for (const fade of document.getAnimations()) {
      fade.pause();
      fade.currentTime = Number(fade.effect?.getComputedTiming().duration) * at;
    }
  }, share);
}

/** The properties of the element that are fading. */
export async function fadesOf(element: Locator): Promise<string[]> {
  return element.evaluate((drawn) =>
    drawn
      .getAnimations()
      .flatMap((fade) => (fade instanceof CSSTransition ? [fade.transitionProperty] : [])),
  );
}

/** Presses the button, and tells how many fades that starts in what it leaves matching. */
export async function fadesOnPress(button: Locator, inside: string): Promise<number> {
  const press = await button.elementHandle();
  return button.page().evaluate(
    async ([pressed, selector]) => {
      pressed?.click();
      const frame = () => new Promise((drawn) => requestAnimationFrame(drawn));
      while (document.querySelector(selector) === null) await frame();
      await frame();
      return document.getAnimations().filter(({ effect }) => {
        const target = effect instanceof KeyframeEffect ? effect.target : null;
        return target?.closest(selector);
      }).length;
    },
    [press as ElementHandle<HTMLElement> | null, inside] as const,
  );
}

export async function stillAll(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.getAnimations().filter((each) => each instanceof CSSTransition).length,
      ),
    )
    .toBe(0);
}
