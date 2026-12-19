import { vi } from 'vitest';
import { restoreWindow, setWindow } from './window-values';

export interface ScrollingPage {
  y(): number;
  scroll(to: number): void;
  /**
   * `window.scrollTo` scrolls the page no further than `to` px from now on, or than what `to`
   * gives as it scrolls. A page already further down moves up to there, with no event.
   */
  reaches(to: number | (() => number)): void;
  /** How many times the page was scrolled by `window.scrollTo`. */
  scrolls(): number;
  /** Every scroll so far was instant, whatever the page's `scroll-behavior`. */
  instant(): boolean;
}

/** Remove it after each test (`removeScrollingPage`). */
export function installScrollingPage(scrollY: number): ScrollingPage {
  let y = scrollY;
  let end = (): number => Infinity;
  let scrolls = 0;
  let instant = true;
  const move = (to: number): void => {
    if (to === y) return;
    y = to;
    window.dispatchEvent(new Event('scroll'));
  };
  setWindow('scrollY', () => y);
  vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
    instant &&= options.behavior === 'instant';
    scrolls++;
    move(Math.min(options.top ?? y, end()));
  }) as typeof window.scrollTo);
  return {
    y: () => y,
    scroll: move,
    reaches: (to) => {
      end = typeof to === 'number' ? () => to : to;
      y = Math.min(y, end());
    },
    scrolls: () => scrolls,
    instant: () => instant,
  };
}

/** The caller restores the spies too (`vi.restoreAllMocks`). */
export function removeScrollingPage(): void {
  restoreWindow();
}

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

  /**
   * `transitionProperty`: what the transition moves, a step's fold unless said; `end`: the values it
   * ends at, as its last keyframe gives them.
   */
  constructor(
    readonly transitionProperty = 'grid-template-rows',
    end: Record<string, string> = {},
  ) {
    super();
    const keyframe = { easing: 'linear', composite: 'auto' as const };
    const effect: AnimationEffect & Pick<KeyframeEffect, 'getKeyframes'> = {
      getComputedTiming: () => ({ progress: this.progress }),
      getKeyframes: () => [
        { ...keyframe, offset: 0, computedOffset: 0 },
        { ...keyframe, offset: 1, computedOffset: 1, ...end },
      ],
      getTiming: () => ({}),
      updateTiming: () => undefined,
    };
    this.effect = effect;
    this.finished = new Promise((resolve, reject) => {
      this.settle = (cut) => {
        if (cut) reject(new DOMException('cut short', 'AbortError'));
        else resolve(this);
      };
    });
    // Cut short with nobody waiting for it, it is not an unhandled rejection.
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
