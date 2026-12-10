export interface TestIntersectionObserver {
  /** Tells who observes `target` whether it is on the screen, as the browser does after a frame. */
  see(target: Element, seen?: boolean): void;
  uninstall(): void;
}

/** Puts an `IntersectionObserver` the test sees for in the window. Uninstall it after each test. */
export function installIntersectionObserver(): TestIntersectionObserver {
  const observers = new Set<Observer>();

  class Observer implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin: string;
    readonly scrollMargin = '';
    readonly thresholds = [0];
    readonly targets = new Set<Element>();

    constructor(
      readonly callback: IntersectionObserverCallback,
      { rootMargin = '' }: IntersectionObserverInit = {},
    ) {
      this.rootMargin = rootMargin;
      observers.add(this);
    }

    observe(target: Element): void {
      this.targets.add(target);
    }

    unobserve(target: Element): void {
      this.targets.delete(target);
    }

    disconnect(): void {
      this.targets.clear();
    }

    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  window.IntersectionObserver = Observer;
  return {
    see(target, seen = true) {
      for (const observer of observers) {
        if (!observer.targets.has(target)) continue;
        const rect = target.getBoundingClientRect();
        observer.callback(
          [
            {
              target,
              isIntersecting: seen,
              intersectionRatio: seen ? 1 : 0,
              boundingClientRect: rect,
              intersectionRect: rect,
              rootBounds: null,
              time: 0,
            },
          ],
          observer,
        );
      }
    },
    uninstall() {
      Reflect.deleteProperty(window, 'IntersectionObserver');
    },
  };
}
