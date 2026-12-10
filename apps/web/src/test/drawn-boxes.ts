/** On the screen, in pixels. */
export type Box = readonly [left: number, top: number, width?: number, height?: number];

/** Gives the page a layout, which jsdom has none of; what `boxOf` answers `null` for has no size. */
export function drawBoxes(boxOf: (element: Element) => Box | null): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width = 0, height = 0] = boxOf(this) ?? [0, 0];
    return new DOMRect(left, top, width, height);
  });
}

/** Where an element's own `translate(…)` takes it. */
export function translated(element: Element): readonly [x: number, y: number] {
  const { transform } = (element as HTMLElement).style;
  const [x = 0, y = 0] = (transform.match(/-?[\d.]+/g) ?? []).map(Number);
  return [x, y];
}
