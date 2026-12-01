/**
 * The page's scroll as a test has it: jsdom scrolls nothing, so `window.scrollTo` moves `scrollY`
 * here, and the browser's Web Animations, which jsdom does not have, stand in as a clock whose
 * place along its curve the test sets.
 */
import { vi } from 'vitest';
import { restoreWindow, setWindow } from './window-values';

export interface ScrollingPage {
  /** How far down the page is, in px. */
  y(): number;
  /** The person scrolls the page `to` px down. */
  scroll(to: number): void;
  /** How many times the page was scrolled by `window.scrollTo`. */
  scrolls(): number;
  /** Every scroll so far was instant, whatever the page's `scroll-behavior`. */
  instant(): boolean;
}

/** The page `scrollY` px down. Remove it after each test (`removeScrollingPage`). */
export function installScrollingPage(scrollY: number): ScrollingPage {
  let y = scrollY;
  let scrolls = 0;
  let instant = true;
  setWindow('scrollY', () => y);
  vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
    instant &&= options.behavior === 'instant';
    y = options.top ?? y;
    scrolls++;
  }) as typeof window.scrollTo);
  return {
    y: () => y,
    scroll: (to) => {
      y = to;
    },
    scrolls: () => scrolls,
    instant: () => instant,
  };
}

/** The page as before `installScrollingPage`; restore the spies (`vi.restoreAllMocks`) too. */
export function removeScrollingPage(): void {
  restoreWindow();
}

export interface AnimationClock {
  /** The timing the last clock was made with. */
  timing(): EffectTiming | undefined;
  /** The last clock made is `progress` along its curve (0 to 1, its easing applied). */
  at(progress: number): void;
  /** The last clock made has reached its end. */
  finish(): void;
  /** How many clocks were cancelled. */
  cancelled(): number;
}

/** Stands in `Animation` and `KeyframeEffect`; uninstall them after each test (`removeAnimationClock`). */
export function installAnimationClock(): AnimationClock {
  let last: Effect | undefined;
  let cancelled = 0;

  class Effect {
    progress: number | null = null;
    finished = false;

    constructor(readonly timing: EffectTiming) {}

    getComputedTiming(): ComputedEffectTiming {
      return { progress: this.progress };
    }
  }

  class Clock {
    private state: AnimationPlayState = 'idle';

    constructor(readonly effect: Effect) {}

    get playState(): AnimationPlayState {
      return this.state === 'running' && this.effect.finished ? 'finished' : this.state;
    }

    play(): void {
      this.state = 'running';
    }

    cancel(): void {
      this.state = 'idle';
      cancelled++;
    }
  }

  // Called with `new`: the object it returns is the one made.
  function keyframeEffect(_target: unknown, _frames: unknown, timing: EffectTiming): Effect {
    last = new Effect(timing);
    return last;
  }

  Object.defineProperty(window, 'KeyframeEffect', { configurable: true, value: keyframeEffect });
  Object.defineProperty(window, 'Animation', { configurable: true, value: Clock });
  return {
    timing: () => last?.timing,
    at: (progress) => {
      if (last) last.progress = progress;
    },
    finish: () => {
      if (last) {
        last.progress = 1;
        last.finished = true;
      }
    },
    cancelled: () => cancelled,
  };
}

/** The browser without Web Animations again, as jsdom is. */
export function removeAnimationClock(): void {
  Reflect.deleteProperty(window, 'KeyframeEffect');
  Reflect.deleteProperty(window, 'Animation');
}
