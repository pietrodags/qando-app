import { Location } from '@angular/common';
import {
  type EnvironmentProviders,
  Service,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { onPageInput } from './page-input';

/** How long a page gone back to has to become as tall as it was left. */
const ARRIVAL_MS = 5000;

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
  /** By the page's place in the history (`placeOf`). */
  private readonly leftAt = new Map<string, number>();
  private shown: { readonly id: number; readonly path: string } | null = null;
  private start!: NavigationStart;
  private stopReturning: () => void = () => undefined;

  constructor() {
    // The router starts its navigation later, when the browser has already scrolled the page.
    inject(Location).subscribe(({ type }) => {
      if (type === 'popstate') this.leave();
    });
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) this.leaveFor(event);
      else if (event instanceof NavigationEnd) this.show(event);
    });
  }

  private leave(): void {
    if (this.shown) this.leftAt.set(placeOf(this.shown.id, this.shown.path), window.scrollY);
  }

  private leaveFor(start: NavigationStart): void {
    this.stopReturning();
    this.start = start;
    if (start.navigationTrigger !== 'popstate') this.leave();
  }

  private show({ id, urlAfterRedirects }: NavigationEnd): void {
    const before = this.shown;
    const path = urlAfterRedirects.replace(/[?#].*/, '');
    this.shown = { id, path };
    if (before === null || before.path === path) return;
    if (this.start.navigationTrigger !== 'popstate') {
      scrollPage(0);
      return;
    }
    const top = this.leftAt.get(placeOf(this.start.restoredState?.navigationId, path));
    if (top !== undefined) this.stopReturning = returnTo(top);
  }
}

/** With its path: the router counts its navigations from one again when the page is reloaded. */
function placeOf(navigationId: number | undefined, path: string): string {
  return `${navigationId} ${path}`;
}

/**
 * Scrolls the page to `top` once it is tall enough, unless the person does anything before. Told by
 * its size, and not at the navigation's end: what it shows arrives later, and a focus moved to it
 * would scroll the page away. Returns what stops it.
 */
function returnTo(top: number): () => void {
  const observer = new ResizeObserver(() => {
    scrollPage(top);
    if (Math.abs(window.scrollY - top) < 1) stop();
  });
  const stop = (): void => {
    observer.disconnect();
    ignoreInput();
    clearTimeout(limit);
  };
  const ignoreInput = onPageInput(stop);
  const limit = setTimeout(stop, ARRIVAL_MS);
  observer.observe(document.body);
  return stop;
}

function scrollPage(top: number): void {
  window.scrollTo({ top, behavior: 'instant' });
}
