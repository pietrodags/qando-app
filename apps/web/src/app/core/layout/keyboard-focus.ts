import {
  DOCUMENT,
  DestroyRef,
  type EnvironmentProviders,
  inject,
  provideEnvironmentInitializer,
} from '@angular/core';
import { byPerson } from '../../shared/ui/page-input';

/**
 * Each time the focus moves, `<html>` gets `data-keyboard-focus` when a key brought it there;
 * `styles/_base.scss` draws the text-field ring only under that mark. Typing never changes the
 * mark: only the next focus does.
 */
export function provideKeyboardFocusRing(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    const document = inject(DOCUMENT);
    const root = document.documentElement;
    let byKeyboard = false;

    const onKey = (): void => {
      byKeyboard = true;
    };
    const onPointer = (event: Event): void => {
      if (byPerson(event)) byKeyboard = false;
    };
    const onFocus = (): void => {
      root.toggleAttribute('data-keyboard-focus', byKeyboard);
    };

    // Captured, so a component that stops an event's propagation cannot hide it from here.
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    document.addEventListener('keydown', onKey, options);
    document.addEventListener('pointerdown', onPointer, options);
    document.addEventListener('focusin', onFocus, options);
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
    });
  });
}
