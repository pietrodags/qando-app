import type { DateSelection } from './date-selection';
import { type DayTimes, NO_TIMES } from './day-times';

type Column =
  | { readonly kind: 'day'; readonly date: string; readonly times: DayTimes }
  | { readonly kind: 'range'; readonly start: string; readonly end: string };

export type TimeColumn = Column & { readonly onScreen: boolean };

/** The years written over the first and the last column on screen; `null` where none is. */
export interface ColumnYears {
  readonly start: string | null;
  readonly end: string | null;
}

const NO_YEARS: ColumnYears = { start: null, end: null };

export interface ColumnWindow {
  readonly columns: readonly TimeColumn[];
  readonly years: ColumnYears;
  /** The place of the first column on screen among them all, from 0. */
  readonly first: number;
  /** How many places the first column on screen can take: 1 when every column fits. */
  readonly places: number;
}

/**
 * `first` is brought into range: one too far puts the last columns on screen, and the window says
 * where they start. `today` is `YYYY-MM-DD`.
 */
export function columnWindow(
  selection: DateSelection,
  first: number,
  visible: number,
  today: string,
): ColumnWindow {
  const days = selection.singles.map((date): Column => ({
    kind: 'day',
    date,
    times: selection.times[date] ?? NO_TIMES,
  }));
  const ranges = [...selection.ranges, ...selection.saved].map(({ start, end }): Column => ({
    kind: 'range',
    start,
    end,
  }));
  const all = [...days, ...ranges].sort(
    (a, b) => firstDay(a).localeCompare(firstDay(b)) || lastDay(a).localeCompare(lastDay(b)),
  );
  const places = Math.max(all.length - visible, 0) + 1;
  const from = Math.min(Math.max(first, 0), places - 1);
  const columns = all.map((column, place): TimeColumn => ({
    ...column,
    onScreen: place >= from && place < from + visible,
  }));
  const onScreen = columns
    .filter((column) => column.onScreen)
    .flatMap((column) => [firstDay(column), lastDay(column)]);
  return { columns, years: yearsOver(onScreen, yearOf(today)), first: from, places };
}

function yearsOver(days: readonly string[], thisYear: string): ColumnYears {
  const years = days.map(yearOf).sort();
  const start = years[0];
  const end = years.at(-1);
  if (start === undefined || end === undefined) return NO_YEARS;
  if (start !== end) return { start, end };
  return start === thisYear ? NO_YEARS : { start, end: null };
}

function firstDay(column: Column): string {
  return column.kind === 'day' ? column.date : column.start;
}

function lastDay(column: Column): string {
  return column.kind === 'day' ? column.date : column.end;
}

function yearOf(date: string): string {
  return date.slice(0, 4);
}
