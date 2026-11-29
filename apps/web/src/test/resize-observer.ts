/** The browser's `ResizeObserver` in a test, which jsdom has not. */
export interface TestResizeObserver {
  /**
   * Tells every observer how tall what it observes is drawn now (its `getBoundingClientRect`), as
   * the browser does before it paints a frame.
   */
  draw(): void;
  /** Takes it away again. */
  uninstall(): void;
}

/** Puts a `ResizeObserver` the test draws for in the window. Uninstall it after each test. */
export function installResizeObserver(): TestResizeObserver {
  const observers = new Set<Observer>();

  class Observer implements ResizeObserver {
    readonly targets = new Set<Element>();

    constructor(readonly callback: ResizeObserverCallback) {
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
  }

  window.ResizeObserver = Observer;
  return {
    draw() {
      for (const observer of observers) {
        const entries = [...observer.targets].map((target): ResizeObserverEntry => {
          const rect = target.getBoundingClientRect();
          const sizes = [{ blockSize: rect.height, inlineSize: 0 }];
          return {
            target,
            contentRect: rect,
            borderBoxSize: sizes,
            contentBoxSize: sizes,
            devicePixelContentBoxSize: sizes,
          };
        });
        if (entries.length > 0) observer.callback(entries, observer);
      }
    },
    uninstall() {
      Reflect.deleteProperty(window, 'ResizeObserver');
    },
  };
}
