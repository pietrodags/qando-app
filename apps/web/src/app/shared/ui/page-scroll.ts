import { Location } from '@angular/common';
import {
  DestroyRef,
  type EnvironmentProviders,
  Service,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';
import {
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';
import { onPageInput } from './page-input';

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
  /** By the history's entry: one gone back to may lead to another page now. */
  private readonly leftAt = new Map<string, { path: string | null; top: number }>();
  /** The history's entry of the page that shows; null while the browser goes to another. */
  private entry: string | null = null;
  private path: string | null = null;
  private goingBack = false;
  private lastSeenAt = 0;
  private returning: Returning = { waits: () => false, stop: () => undefined };

  constructor() {
    this.location.subscribe(({ type, url }) => {
      if (type !== 'popstate') return;
      // The browser tells of a scroll only with its next frame. Sent to a part of the page, Firefox
      // and Safari have scrolled it there already.
      if (!url?.includes('#') || pathOf(url) !== this.path) this.recordScroll();
      // The router starts no navigation to another entry at the same address.
      this.returning.stop();
      // The browser scrolls the page it leaves before the router starts a navigation.
      this.entry = null;
    });
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.record();
        this.returning.stop();
        this.goingBack = event.navigationTrigger === 'popstate';
      } else if (event instanceof NavigationEnd) {
        this.show(event);
      } else if (event instanceof NavigationSkipped || event instanceof NavigationError) {
        // The same page, though its entry may be another one at its address, or lose its mark.
        this.entry = this.entryNow(event.id);
        this.record();
      }
    });
    const listening = new AbortController();
    window.addEventListener(
      'scroll',
      () => {
        this.recordScroll();
      },
      { signal: listening.signal },
    );
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
    });
  }

  private show({ id, urlAfterRedirects }: NavigationEnd): void {
    const before = this.path;
    this.path = pathOf(urlAfterRedirects);
    this.entry = this.entryNow(id);
    const left = this.goingBack ? this.leftAt.get(this.entry) : undefined;
    const sentOn = left !== undefined && left.path !== this.path;
    if (before !== null && (before !== this.path || sentOn)) this.open(sentOn ? 0 : left?.top);
    this.record();
  }

  private open(top: number | undefined): void {
    if (!this.goingBack) scrollPage(0);
    else if (top !== undefined)
      this.returning = returnTo(top, () => {
        this.lastSeenAt = window.scrollY;
      });
  }

  /** A page that stopped short of its place and was not scrolled since keeps that place. */
  private recordScroll(): void {
    if (window.scrollY !== this.lastSeenAt) this.record();
  }

  private record(): void {
    this.lastSeenAt = window.scrollY;
    if (this.entry !== null && !this.returning.waits()) {
      this.leftAt.set(this.entry, { path: this.path, top: this.lastSeenAt });
    }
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
 * Not scrolled just once, at the navigation's end: what the page shows arrives later, and a focus
 * moved to it would scroll the page away.
 */
function returnTo(top: number, stopped: () => void): Returning {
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
    stopped();
  };
  const ignoreInput = onPageInput(stop);
  const limit = setTimeout(stop, ARRIVAL_MS);
  observer.observe(document.body);
  return { waits: () => waiting, stop };
}

/** Angular's `Location` writes the first page's address with no slash when it has a fragment. */
function pathOf(url: string): string {
  return url.replace(/[?#].*/, '') || '/';
}

function scrollPage(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
}
