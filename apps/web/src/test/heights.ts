/**
 * jsdom lays nothing out: from here each element is as tall as its inline `height`, else as its
 * `data-height`, else as its children in the flow, one under another (as the tallest of them with
 * `data-side-by-side`), and starts `data-top` down the page. `scale` is the size the page is drawn
 * at, which its layout knows nothing of. `vi.restoreAllMocks()` undoes it.
 */
export function installHeights({ scale = 1 } = {}): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const height = heightOf(this) * scale;
    const top = Number(this.dataset['top'] ?? 0) * scale;
    return { height, top, bottom: top + height } as DOMRect;
  });
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);
    const height = (): string => `${String(heightOf(element as HTMLElement))}px`;
    return new Proxy(style, {
      get: (target, name) => {
        if (name === 'height') return height();
        if (name === 'getPropertyValue') {
          return (property: string) =>
            property === 'height' ? height() : target.getPropertyValue(property);
        }
        return Reflect.get(target, name) as unknown;
      },
    });
  });
}

function heightOf(element: HTMLElement): number {
  if (element.style.height !== '') return parseFloat(element.style.height);
  const given = element.dataset['height'];
  if (given !== undefined) return Number(given);
  const heights = ([...element.children] as HTMLElement[])
    .filter(({ style }) => style.position !== 'absolute')
    .map(heightOf);
  return 'sideBySide' in element.dataset
    ? Math.max(0, ...heights)
    : heights.reduce((sum, height) => sum + height, 0);
}
