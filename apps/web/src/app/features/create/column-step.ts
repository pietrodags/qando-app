import type { DateSelection } from './date-selection';
import { isCounting } from './option-counter';

/** What comes and goes under the hours of the columns, as a text that changes only with it. */
export function underHours(selection: DateSelection): string {
  const saved = Object.values(selection.times).map((times) => times.saved.length);
  return JSON.stringify([isCounting(selection), saved.filter((count) => count > 0)]);
}
