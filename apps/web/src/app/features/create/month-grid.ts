import { type Shape, shapeOf } from '../../shared/ui/day-shape';
import { type DateRange, type DateSelection, type Drag, rangeOn } from './date-selection';
import { daysFrom } from './days-from';

/** Both included, as `YYYY-MM-DD`. */
export interface DaySpan {
  readonly first: string;
  readonly last: string;
}

/**
 * Whether a strip drawn along days in a row goes on to the day before and the day after, in this
 * month or not.
 */
export interface StripPart {
  readonly before: boolean;
  readonly after: boolean;
}

export interface GridDay extends Shape {
  readonly date: string;
  readonly day: number;
  readonly state: 'off' | 'free' | 'single' | 'range';
  readonly range: DateRange | null;
  readonly drag: 'anchor' | 'way' | 'reached' | null;
  /**
   * The day's part in the bands of the saved ranges, which run along their days with nothing
   * marked on them: two ranges that share days are one band, two that only meet are two. `null`
   * outside them.
   */
  readonly saved: StripPart | null;
  /** The day's part in the saved range looked at, whatever is marked on it; `null` outside it. */
  readonly viewed: StripPart | null;
}

/** A month to draw: blanks for the weekdays before the 1st (Monday first), then every day. */
export interface MonthGrid {
  readonly leadingBlanks: number;
  readonly days: readonly GridDay[];
}

export type DayMove = { readonly days: number } | { readonly months: number };

/**
 * `month` as `YYYY-MM`. While a drag goes on, its days are drawn as the drag (a range dragged by an
 * end is not a range meanwhile) and the rest as the drag would leave them.
 */
export function monthGrid(
  month: string,
  eligible: DaySpan,
  selection: DateSelection,
  drag: Drag | null = null,
  viewed: DateRange | null = null,
): MonthGrid {
  const first = `${month}-01`;
  const rows = {
    // getUTCDay counts from Sunday.
    leadingBlanks: (new Date(first).getUTCDay() + 6) % 7,
    days: Array.from({ length: daysIn(month) }, (_, index) => daysFrom(first, index)),
  };
  const left = drag?.result ?? selection;
  const free = (date: string): boolean =>
    !partIn(drag, date) && !left.singles.includes(date) && !rangeOn(left, date);
  const days = rows.days.map((date, index): GridDay => {
    const base = { date, day: index + 1, range: null, drag: null, saved: null };
    const seen = { ...base, viewed: partOf(date, viewed ? [viewed] : []) };
    const alone = shapeOf(index, date, { start: date, end: date }, rows);
    if (date < eligible.first || date > eligible.last) return { ...seen, ...alone, state: 'off' };
    const single = selection.singles.includes(date) ? 'single' : 'free';
    const dragged = partIn(drag, date);
    if (dragged) return { ...seen, ...alone, state: single, drag: dragged };
    const range = rangeOn(left, date);
    if (!range) return { ...seen, ...alone, state: single, saved: partOf(date, left.saved, free) };
    return { ...seen, ...shapeOf(index, date, range, rows), state: 'range', range };
  });
  return { leadingBlanks: rows.leadingBlanks, days };
}

function inRange(date: string, { start, end }: DateRange): boolean {
  return start <= date && date <= end;
}

function partOf(
  date: string,
  ranges: readonly DateRange[],
  shown: (date: string) => boolean = () => true,
): StripPart | null {
  const through = ranges.filter((range) => inRange(date, range));
  if (through.length === 0 || !shown(date)) return null;
  const joins = (other: string): boolean =>
    shown(other) && through.some((range) => inRange(other, range));
  return { before: joins(daysFrom(date, -1)), after: joins(daysFrom(date, 1)) };
}

function partIn(drag: Drag | null, date: string): 'anchor' | 'way' | 'reached' | null {
  if (!drag || date < drag.first || date > drag.last) return null;
  if (date === drag.anchor) return 'anchor';
  return date === drag.first || date === drag.last ? 'reached' : 'way';
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function addMonths(month: string, months: number): string {
  const [year, monthOfYear] = month.split('-').map(Number) as [number, number];
  const moved = new Date(Date.UTC(year, monthOfYear - 1 + months, 1));
  return monthOf(moved.toISOString());
}

/**
 * By months, to the same day of the month, or its last day when the month is shorter; never outside
 * the eligible days.
 */
export function movedDay(date: string, move: DayMove, eligible: DaySpan): string {
  const moved = 'days' in move ? daysFrom(date, move.days) : sameDay(date, move.months);
  return within(moved, eligible.first, eligible.last);
}

export function monthWithin(month: string, eligible: DaySpan): string {
  return within(month, monthOf(eligible.first), monthOf(eligible.last));
}

export type DatePart = 'year' | 'month' | 'day';

/** On the month's last day when the month is shorter, and never outside the eligible days. */
export function withPart(date: string, part: DatePart, value: number, eligible: DaySpan): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const parts = { year, month, day, [part]: value };
  const monthSet = `${String(parts.year)}-${String(parts.month).padStart(2, '0')}`;
  const daySet = Math.min(parts.day, daysIn(monthSet));
  return within(`${monthSet}-${String(daySet).padStart(2, '0')}`, eligible.first, eligible.last);
}

/** Dates and months as text sort by time. */
function within(value: string, first: string, last: string): string {
  if (value < first) return first;
  return value > last ? last : value;
}

function sameDay(date: string, months: number): string {
  const month = addMonths(monthOf(date), months);
  const day = Math.min(Number(date.slice(8)), daysIn(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}

function daysIn(month: string): number {
  // The day before the 1st of the next month is the last day of this one.
  return Number(daysFrom(`${addMonths(month, 1)}-01`, -1).slice(8));
}
