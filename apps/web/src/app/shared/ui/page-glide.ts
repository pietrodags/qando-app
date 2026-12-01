/** A glide of the page to its top (`glideToTop`). */
export interface Glide {
  /** Settles once the page is at its top or the glide has stopped; never rejects. */
  readonly done: Promise<void>;
  /** Stops the glide where the page is. */
  stop(): void;
}

/** The motion the page glides with: its duration in ms and its CSS easing. */
export interface GlideTiming {
  readonly duration: number;
  readonly easing: string;
}

/**
 * Scrolls the page to its top frame by frame along `timing`, so that it moves together with a CSS
 * transition of the same timing. A touch, a press, the wheel or a key while it glides gives the
 * page back to the person: it stops where it is. `null` when there is nothing to glide: the page
 * is at its top, or goes there at once because `timing` has no duration (reduced motion) or the
 * browser has no Web Animations.
 */
export function glideToTop({ duration, easing }: GlideTiming): Glide | null {
  const from = window.scrollY;
  if (from <= 0) return null;
  if (duration <= 0 || !('KeyframeEffect' in window)) {
    scrollTo(0);
    return null;
  }
  // An animation of nothing, for its progress: the browser applies the CSS easing itself, exactly
  // as it does to the transition the page moves with.
  const clock = new Animation(
    new KeyframeEffect(null, null, { duration, easing, fill: 'forwards' }),
  );
  const inputs = ['touchstart', 'pointerdown', 'wheel', 'keydown'];
  let end = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  let frame = 0;
  const stop = (): void => {
    cancelAnimationFrame(frame);
    clock.cancel();
    for (const input of inputs) window.removeEventListener(input, stop, true);
    end();
  };
  const move = (): void => {
    scrollTo(from * (1 - (clock.effect?.getComputedTiming().progress ?? 0)));
    if (clock.playState === 'finished') stop();
    else frame = requestAnimationFrame(move);
  };
  for (const input of inputs) {
    window.addEventListener(input, stop, { capture: true, passive: true });
  }
  clock.play();
  frame = requestAnimationFrame(move);
  return { done, stop };
}

/** Instant even where the page asks for smooth scrolling: the glide is what moves it. */
function scrollTo(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
}
