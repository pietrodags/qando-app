/**
 * Moves the focus to `element`, which the page shows of its own accord (its content arrived, or
 * took the place of what the person used), only while the focus is free: on nothing (the page
 * itself) or on what holds `element` (its card, which a change of step focused). Moved anywhere
 * else meanwhile (the account menu opened while the page loaded, a link reached with Tab), it
 * stays where the person put it, as with the browser's own `autofocus`.
 */
export function focusIfFree(element: HTMLElement): void {
  if (element.ownerDocument.activeElement?.contains(element)) element.focus();
}
