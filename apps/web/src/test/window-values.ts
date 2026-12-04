type WindowValue = 'innerWidth' | 'innerHeight' | 'scrollY';

// jsdom keeps these as the window's own properties, and spec files may share one page: deleting one
// would leave it undefined for every file that runs after, so what the window had is kept and given
// back.
const originals = new Map<WindowValue, PropertyDescriptor | undefined>();

export function setWindow(name: WindowValue, value: number | (() => number)): void {
  if (!originals.has(name)) originals.set(name, Object.getOwnPropertyDescriptor(window, name));
  Object.defineProperty(
    window,
    name,
    typeof value === 'number' ? { configurable: true, value } : { configurable: true, get: value },
  );
}

export function restoreWindow(): void {
  for (const [name, original] of originals) {
    if (original === undefined) Reflect.deleteProperty(window, name);
    else Object.defineProperty(window, name, original);
  }
  originals.clear();
}
