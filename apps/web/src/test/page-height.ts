import { restoreWindow, setWindow } from './window-values';

export interface TestPage {
  scroll(scrollY: number): void;
  /** How tall the page is kept, in px; `null` while nothing keeps it. */
  kept(): number | null;
}

export function installTestPage(scrollY: number, screenHeight?: number): TestPage {
  setWindow('scrollY', scrollY);
  if (screenHeight !== undefined) setWindow('innerHeight', screenHeight);
  return {
    scroll: (to) => {
      setWindow('scrollY', to);
    },
    kept: () => {
      const height = document.documentElement.style.getPropertyValue('min-block-size');
      return height === '' ? null : Number.parseFloat(height);
    },
  };
}

/** Also gives back every value of the window a test set with `setWindow`. */
export function removeTestPage(): void {
  restoreWindow();
  document.documentElement.style.removeProperty('min-block-size');
}
