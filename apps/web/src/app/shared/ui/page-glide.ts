/** A glide of the page to its top (`glideToTop`). */
export interface Glide {
  /** Settles once the page is at its top or the glide has stopped; never rejects. */
  readonly done: Promise<void>;
  /** Stops the glide where the page is. */
  stop(): void;
}

/**
 * Scrolls the page to its top frame by frame along `motion`'s progress, its easing applied, so that
 * the page moves with it and is at its top when it ends, also when the motion is cut short. A
 * touch, a press, the wheel or a key while it glides gives the page back to the person: it stops
 * where it is. `null` when nothing glides: the page is at its top, or goes there at once because
 * there is no motion to follow (none runs with reduced motion, nor without Web Animations).
 */
export function glideToTop(motion: Animation | undefined): Glide | null {
  const from = window.scrollY;
  if (from <= 0) return null;
  if (motion === undefined) {
    scrollTo(0);
    return null;
  }
  const inputs = ['touchstart', 'pointerdown', 'wheel', 'keydown'];
  let end = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  let frame = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    for (const input of inputs) window.removeEventListener(input, stop, true);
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
  for (const input of inputs) {
    window.addEventListener(input, stop, { capture: true, passive: true });
  }
  frame = requestAnimationFrame(move);
  return { done, stop };
}

/** Instant even where the page asks for smooth scrolling: the glide is what moves it. */
function scrollTo(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
}
