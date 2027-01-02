/** Whether both hold the same strings, in any order. */
export function sameMembers(some: readonly string[], others: readonly string[]): boolean {
  const sorted = some.toSorted();
  const compared = others.toSorted();
  return sorted.length === compared.length && sorted.every((one, at) => one === compared[at]);
}
