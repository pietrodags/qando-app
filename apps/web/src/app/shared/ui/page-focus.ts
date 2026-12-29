import {
  DOCUMENT,
  DestroyRef,
  type EnvironmentProviders,
  Service,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';
import { NavigationStart, Router } from '@angular/router';

/**
 * Moves the focus to what a page shows of its own accord (its content arrived, or took the place
 * of what the person used) only while the focus is free, as the browser's own autofocus does:
 * on nothing (the page itself), on what is leaving (`inert`, which keeps it until it is next
 * drawn), on what holds that element (its card, which a change of step focused), or still where it
 * was as the person asked for what arrives: a navigation (the link pressed: the header's logo
 * outlives the navigation and keeps the focus in most browsers), or a request a page says it sent
 * (`asked`; the phrase sent from its text box). Moved anywhere since (the account menu opened while
 * the page loaded, a link reached with Tab, even the link pressed reached again), the focus stays
 * where the person put it.
 */
@Service()
export class PageFocus {
  private readonly document = inject(DOCUMENT);
  private askedFrom: Element | null = null;

  constructor() {
    const listening = new AbortController();
    this.document.addEventListener(
      'focusin',
      ({ target }) => {
        // The browser tells of the focus again on the element that keeps it as its window comes
        // back: that is no move.
        if (target !== this.askedFrom) this.askedFrom = null;
      },
      // Captured, so an element that stops its focus event cannot hide the move from here.
      { capture: true, signal: listening.signal },
    );
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
    });
    // The router lives and ends with this service: its events need no unsubscribing.
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) this.asked();
    });
  }

  asked(): void {
    this.askedFrom = this.document.activeElement;
  }

  moveTo(element: HTMLElement | null | undefined, options?: FocusOptions): void {
    if (!element) return;
    const focused = this.document.activeElement;
    const free =
      focused === this.askedFrom || !!focused?.contains(element) || !!focused?.closest('[inert]');
    if (free) element.focus(options);
  }
}

/** Starts `PageFocus` with the app, so that it sees the navigation that brings the first page. */
export function providePageFocus(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => inject(PageFocus));
}
