import type { DateSelection } from './date-selection';
import { type DayTimes, NO_TIMES } from './day-times';

/** What a column is of, before it is known whether it is on screen. */
type Column =
  | { readonly kind: 'day'; readonly date: string; readonly times: DayTimes }
  | { readonly kind: 'range'; readonly start: string; readonly end: string };

/**
 * A column of the times step: a date of its own with its times, marked and saved; or a range of
 * days, marked or saved, which has no times. Each says whether it is one of the columns on screen.
 */
export type TimeColumn = Column & { readonly onScreen: boolean };

/**
 * The years over the columns on screen, `null` where none: over the first one the year of its
 * days and over the last one the year the days reach into, when they fall in two years; only over
 * the first one when the days all fall in a year other than today's; none when they are all of
 * today's year.
 */
export interface ColumnYears {
  readonly start: string | null;
  readonly end: string | null;
}

const NO_YEARS: ColumnYears = { start: null, end: null };

/** The columns of the times step, and which of them are on screen. */
export interface ColumnWindow {
  /** Every column, in order. */
  readonly columns: readonly TimeColumn[];
  /** The years over the columns on screen. */
  readonly years: ColumnYears;
  /** The place of the first column on screen among them all, from 0. */
  readonly first: number;
  /** How many places the first column on screen can take: 1 when every column fits. */
  readonly places: number;
}

/**
 * The columns of the times step, the `visible` ones from the one at `first` on screen. The
 * columns are one for each date of its own, each range and each saved range, by first day; on
 * the same day, the date of its own and then the ranges from the shortest. The screen is never
 * left with room after the last column: a `first` too far puts the last columns on screen, and
 * gives the place they start at. `today` (`YYYY-MM-DD`) tells this year, which goes unnamed.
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

/** The years over the columns whose days are `days`, in any order, in `thisYear`. */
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
