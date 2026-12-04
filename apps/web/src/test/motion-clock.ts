import { gsap } from 'gsap';

export interface MotionClock {
  advance(ms: number): void;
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
