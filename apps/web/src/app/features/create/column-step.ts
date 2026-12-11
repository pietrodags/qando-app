import type { DateSelection } from './date-selection';
import { isCounting } from './option-counter';

/**
 * Whether the options are counted under the columns, and how many saved times each has under its
 * hours, as a text that changes only with them.
 */
export function underHours(selection: DateSelection): string {
  const saved = Object.entries(selection.times)
    .filter(([, times]) => times.saved.length > 0)
    .map(([date, times]) => `${date} ${String(times.saved.length)}`);
  // The dates are in no order of their own: a mark changes it.
  return JSON.stringify([isCounting(selection), saved.sort()]);
}
