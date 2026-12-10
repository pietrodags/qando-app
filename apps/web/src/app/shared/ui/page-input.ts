/**
 * Calls `listener` at each thing the person does to the page (a touch, a press, the wheel, a key),
 * even one stopped from reaching the window, until the function it returns is called.
 */
export function onPageInput(listener: () => void): () => void {
  const listening = new AbortController();
  const hear = (event: Event): void => {
    if (byPerson(event)) listener();
  };
  for (const input of ['touchstart', 'pointerdown', 'wheel', 'keydown']) {
    window.addEventListener(input, hear, {
      capture: true,
      passive: true,
      signal: listening.signal,
    });
  }
  return () => {
    listening.abort();
  };
}

/** Nobody can press what is inert: an input there is a demonstration's, which plays in it. */
export function byPerson({ target }: Event): boolean {
  return !(target instanceof Element) || target.closest('[inert]') === null;
}
