import {
  DOCUMENT,
  DestroyRef,
  type EnvironmentProviders,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';

/**
 * The page always keeps room for its scrollbars, on both sides (`styles/_base.scss`); where
 * scrollbars float over the page (a trackpad on a Mac, a phone) nothing is marked. Measured again
 * on every resize: a zoom, a window moved to a screen scaled otherwise.
 */
export function provideScrollbarRoom(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    const root = inject(DOCUMENT).documentElement;

    const measure = (): void => {
      // The page's own box, not `clientWidth`: Chromium reports the window's whole width there
      // while its scrollbars are hidden, though it keeps their room.
      root.toggleAttribute('data-scrollbar-room', window.innerWidth > root.offsetWidth);
    };

    measure();
    const listening = new AbortController();
    window.addEventListener('resize', measure, { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
    });
  });
}
