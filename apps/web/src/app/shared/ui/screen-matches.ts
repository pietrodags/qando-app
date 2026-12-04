import { DestroyRef, type Signal, inject, signal } from '@angular/core';

export const TOUCH_QUERY = '(hover: none), (pointer: coarse)';

/** Must be called in an injection context. */
export function screenMatches(query: string): Signal<boolean> {
  const list = window.matchMedia(query);
  const matches = signal(list.matches);
  const changed = (event: MediaQueryListEvent): void => {
    matches.set(event.matches);
  };
  list.addEventListener('change', changed);
  inject(DestroyRef).onDestroy(() => {
    list.removeEventListener('change', changed);
  });
  return matches.asReadonly();
}
