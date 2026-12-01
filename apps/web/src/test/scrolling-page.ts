/**
 * The page's scroll as a test has it: jsdom scrolls nothing, so `window.scrollTo` moves `scrollY`
 * here; and a CSS transition the test moves along its curve, which jsdom never runs.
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

/**
 * A CSS transition as a test moves it, which jsdom never runs: by default a step's fold
 * (`grid-template-rows`), the motion the page glides with. `at` places it along its curve; `finish` ends it and `cancel`
 * cuts it short, as the browser does.
 */
export class TestTransition extends EventTarget implements Animation {
  readonly effect: AnimationEffect;
  readonly finished: Promise<Animation>;
  readonly ready: Promise<Animation> = Promise.resolve(this);
  playState: AnimationPlayState = 'running';
  currentTime: CSSNumberish | null = null;
  id = '';
  oncancel = null;
  onfinish = null;
  onremove = null;
  readonly overallProgress = null;
  readonly pending = false;
  playbackRate = 1;
  readonly replaceState = 'active';
  startTime: CSSNumberish | null = null;
  timeline: AnimationTimeline | null = null;
  private progress: number | null = 0;
  private settle: (cut: boolean) => void = () => undefined;

  /** `transitionProperty`: what the transition moves, a step's fold unless said. */
  constructor(readonly transitionProperty = 'grid-template-rows') {
    super();
    this.effect = {
      getComputedTiming: () => ({ progress: this.progress }),
      getTiming: () => ({}),
      updateTiming: () => undefined,
    };
    this.finished = new Promise((resolve, reject) => {
      this.settle = (cut) => {
        if (cut) reject(new DOMException('cut short', 'AbortError'));
        else resolve(this);
      };
    });
    // A test that never ends it leaves it pending, not unhandled.
    this.finished.catch(() => undefined);
  }

  /** `progress` along its curve, its easing applied (0 to 1). */
  at(progress: number): void {
    this.progress = progress;
  }

  finish(): void {
    this.progress = null;
    this.playState = 'finished';
    this.settle(false);
  }

  cancel(): void {
    this.progress = null;
    this.playState = 'idle';
    this.settle(true);
  }

  readonly commitStyles = (): void => undefined;
  readonly pause = (): void => undefined;
  readonly persist = (): void => undefined;
  readonly play = (): void => undefined;
  readonly reverse = (): void => undefined;
  readonly updatePlaybackRate = (): void => undefined;
}
