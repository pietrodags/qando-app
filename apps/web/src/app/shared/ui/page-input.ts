/**
 * Calls `listener` at each thing the person does to the page (a touch, a press, the wheel, a key),
 * even one stopped from reaching the window, until the function it returns is called.
 */
export function onPageInput(listener: () => void): () => void {
  const listening = new AbortController();
  for (const input of ['touchstart', 'pointerdown', 'wheel', 'keydown']) {
    window.addEventListener(input, listener, {
      capture: true,
      passive: true,
      signal: listening.signal,
    });
  }
  return () => {
    listening.abort();
  };
}
