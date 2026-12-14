import { expect, type ElementHandle, type Locator, type Page } from '@playwright/test';

/**
 * Runs `act`, and holds every fade of the page at a share of its way in the first frame in which
 * `element` has one that it did not have before `act`. Watched from before `act`: a watch begun
 * after it may come once that fade has ended, and wait for one that never comes.
 */
export async function holdFades(
  element: Locator,
  share: number,
  act: () => Promise<unknown>,
): Promise<void> {
  const watch = await element.evaluateHandle((fading, at) => {
    const before = new Set(fading.getAnimations());
    // Returned bare, the promise would be awaited here, before `act` starts the fade it waits for.
    return {
      held: new Promise<void>((resolve) => {
        const look = (): void => {
          if (fading.getAnimations().every((fade) => before.has(fade))) {
            requestAnimationFrame(look);
            return;
          }
          for (const fade of document.getAnimations()) {
            fade.pause();
            fade.currentTime = Number(fade.effect?.getComputedTiming().duration) * at;
          }
          resolve();
        };
        requestAnimationFrame(look);
      }),
    };
  }, share);
  await act();
  await watch.evaluate(({ held }) => held);
}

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
