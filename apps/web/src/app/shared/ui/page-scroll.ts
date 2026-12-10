import { Location } from '@angular/common';
import {
  type EnvironmentProviders,
  Service,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';
import { NavigationEnd, NavigationSkipped, NavigationStart, Router } from '@angular/router';
import { onPageInput } from './page-input';

/** How long a page gone back to has to become tall enough for where it was left. */
const ARRIVAL_MS = 5000;

const ENTRY = 'pageEntry';

/**
 * Starts with the app. A page opened from a link shows from its top; one the browser goes back or
 * forward to, where it was left. A change of only the query or the fragment leaves the scroll
 * alone.
 */
export function providePageScroll(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => inject(PageScroll));
}

@Service()
class PageScroll {
  private readonly location = inject(Location);
  private readonly leftAt = new Map<string, number>();
  /** The history's entry of the page that shows; null while the browser goes to another. */
  private entry: string | null = null;
  private path: string | null = null;
  private goingBack = false;
  private returning: Returning = { waits: () => false, stop: () => undefined };

  constructor() {
    this.location.subscribe(({ type }) => {
      if (type !== 'popstate') return;
      // The router starts its navigation later, when the browser has already scrolled the page.
      this.leave();
      this.entry = null;
    });
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.leave();
        this.returning.stop();
        this.goingBack = event.navigationTrigger === 'popstate';
      } else if (event instanceof NavigationSkipped) {
        // To another entry of the same address, too.
        this.entry = this.entryNow(event.id);
      } else if (event instanceof NavigationEnd) {
        this.show(event);
      }
    });
  }

  private leave(): void {
    if (this.entry !== null && !this.returning.waits()) {
      this.leftAt.set(this.entry, window.scrollY);
    }
  }

  private show({ id, urlAfterRedirects }: NavigationEnd): void {
    const before = this.path;
    this.path = urlAfterRedirects.replace(/[?#].*/, '');
    this.entry = this.entryNow(id);
    if (before === null || before === this.path) return;
    if (!this.goingBack) {
      scrollPage(0);
      return;
    }
    const top = this.leftAt.get(this.entry);
    if (top !== undefined) this.returning = returnTo(top);
  }

  /**
   * Kept in the history's state. The router's own number of the entry changes each time the browser
   * goes back to it, and starts again when the app is loaded again.
   */
  private entryNow(navigationId: number): string {
    const state = this.location.getState() as Readonly<Record<string, unknown>> | null;
    const known = state?.[ENTRY];
    if (typeof known === 'string') return known;
    const entry = `${performance.timeOrigin} ${navigationId}`;
    this.location.replaceState(this.location.path(true), '', { ...state, [ENTRY]: entry });
    return entry;
  }
}

interface Returning {
  waits(): boolean;
  stop(): void;
}

/**
 * Scrolls the page to `top` once it is tall enough, unless the person does anything before. Told by
 * its size, and not at the navigation's end: what it shows arrives later, and a focus moved to it
 * would scroll the page away.
 */
function returnTo(top: number): Returning {
  let waiting = true;
  const observer = new ResizeObserver(() => {
    scrollPage(top);
    if (Math.abs(window.scrollY - top) < 1) stop();
  });
  const stop = (): void => {
    waiting = false;
    observer.disconnect();
    ignoreInput();
    clearTimeout(limit);
  };
  const ignoreInput = onPageInput(stop);
  const limit = setTimeout(stop, ARRIVAL_MS);
  observer.observe(document.body);
  return { waits: () => waiting, stop };
}

function scrollPage(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
}
