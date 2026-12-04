/** Throws only for a programming error: what the grammar has just checked is there. */
export function known<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new TypeError('The date reader counted on a value that is missing');
  }
  return value;
}
