/**
 * What fades or moves in the elements, or in what is inside them, gets where it goes at once, also
 * what the last change of the page has yet to start.
 */
export function endFades(elements: Iterable<Element>): void {
  for (const element of elements) {
    if (!('getAnimations' in element)) continue;
    for (const fade of element.getAnimations({ subtree: true })) fade.finish();
  }
}
