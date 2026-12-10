import { onPageInput } from './page-input';

export interface Glide {
  /** Settles once the page is at its top or the glide has stopped; never rejects. */
  readonly done: Promise<void>;
  stop(): void;
}

/**
 * Scrolls the page to its top along `motion`'s progress, its easing applied, and leaves it there
 * when the motion ends, also when it is cut short. Any input while it glides gives the page back to
 * the person: it stops where it is. `null` when nothing glides: the page is at its top, or goes
 * there at once because there is no motion to follow (none runs with reduced motion, nor without
 * Web Animations).
 */
export function glideToTop(motion: Animation | undefined): Glide | null {
  const from = window.scrollY;
  if (from <= 0) return null;
  if (motion === undefined) {
    scrollTo(0);
    return null;
  }
  let end = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  let frame = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    ignoreInput();
    end();
  };
  const move = (): void => {
    if (motion.playState === 'running') {
      scrollTo(from * (1 - (motion.effect?.getComputedTiming().progress ?? 0)));
      frame = requestAnimationFrame(move);
      return;
    }
    scrollTo(0);
    stop();
  };
  const ignoreInput = onPageInput(stop);
  frame = requestAnimationFrame(move);
  return { done, stop };
}

/** Instant even where the page asks for smooth scrolling: the glide is what moves it. */
function scrollTo(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
}
