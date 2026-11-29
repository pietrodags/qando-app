import { gsap } from 'gsap';

/** The clock of the motion (GSAP's) in a test: still until the test moves it on. */
export interface MotionClock {
  /** Moves every motion on by `ms` milliseconds. */
  advance(ms: number): void;
  /** Gives GSAP its own frames back, with no motion left from the test. */
  uninstall(): void;
}

/**
 * Stops GSAP's frames, for the test to move the motion on itself: GSAP keeps the clock it read
 * when it loaded, which a test's fake timers do not reach. Uninstall it after each test.
 */
export function installMotionClock(): MotionClock {
  gsap.ticker.remove(gsap.updateRoot);
  let now = gsap.ticker.time;
  gsap.updateRoot(now);
  return {
    advance(ms) {
      now += ms / 1000;
      gsap.updateRoot(now);
    },
    uninstall() {
      gsap.globalTimeline.clear();
      gsap.ticker.add(gsap.updateRoot);
    },
  };
}
