import { MAX_OPTIONS, type ProposedOption } from '@qando/domain';
import { type DayTimes, NO_TIMES, optionsOf, timesOf, withTimeRead } from './day-times';
import { daysFrom } from './days-from';

/** Days in a row proposed as one option: two at least, both ends included. */
export interface DateRange {
  readonly start: string;
  readonly end: string;
}

/**
 * Every date is a calendar value as `YYYY-MM-DD`. No day is marked twice: not in two ranges, nor in
 * a range and on its own. A saved range is no longer marked: its days are free again, to be marked
 * as other options, though not as that same range again. Only a date of its own has times, and they
 * go with it: unmarked, taken into a range or cleared, it is left with none. The event takes
 * `MAX_OPTIONS` at most: a press or a drag never leaves more, nor two options alike.
 */
export interface DateSelection {
  /** The days marked one by one, each an option of its own even next to another; in order. */
  readonly singles: readonly string[];
  /** The ranges, each one option, in order; two that touch stay two. */
  readonly ranges: readonly DateRange[];
  /**
   * The ranges saved from the calendar, each one option; by first day, then by last day, no two
   * alike and none like a marked range. They can share days with each other and with the marked
   * dates.
   */
  readonly saved: readonly DateRange[];
  /**
   * The times of the dates of their own, marked and saved, by date; a date without times has no
   * entry, and no date has times while they are not asked for.
   */
  readonly times: Readonly<Record<string, DayTimes>>;
  /** The organizer asked for times on the dates of their own. */
  readonly timed: boolean;
}

/** A drag over the calendar: the days it joins, and the dates it leaves once released. */
export interface Drag {
  /**
   * The day the drag is made from, one of its two ends: the day pressed, or the other end of the
   * range when the day pressed is an end of one.
   */
  readonly anchor: string;
  readonly first: string;
  readonly last: string;
  /**
   * The saved range from the drag's first day to its last, when there is one: that range is an
   * option already, so the drag leaves the dates as they were. `null` for any other drag.
   */
  readonly alreadySaved: DateRange | null;
  readonly result: DateSelection;
}

export const NO_DATES: DateSelection = {
  singles: [],
  ranges: [],
  saved: [],
  times: {},
  timed: false,
};

export function pressDay(selection: DateSelection, date: string): DateSelection {
  const range = rangeOn(selection, date);
  if (range) return { ...selection, ranges: selection.ranges.filter((other) => other !== range) };
  if (selection.singles.includes(date)) {
    return withSingles(
      selection,
      selection.singles.filter((single) => single !== date),
    );
  }
  if (isFull(selection)) return selection;
  return { ...selection, singles: [...selection.singles, date].sort() };
}

export function dragDays(selection: DateSelection, from: string, to: string): Drag | null {
  const held = rangeOn(selection, from);
  if (held && from !== held.start && from !== held.end) return null;
  // A range dragged from one end is made again from its other end.
  const anchor = !held ? from : from === held.start ? held.end : held.start;
  const others = selection.ranges.filter((range) => range !== held);
  const reached = reachedFrom(anchor, to, others);
  const [first, last] = reached < anchor ? [reached, anchor] : [anchor, reached];
  const alreadySaved =
    selection.saved.find((range) => alike(range, { start: first, end: last })) ?? null;
  if (alreadySaved) return { anchor, first, last, alreadySaved, result: selection };
  const singles = selection.singles.filter((single) => single < first || single > last);
  const result =
    first === last
      ? { ...withSingles(selection, [...singles, first].sort()), ranges: others }
      : {
          ...withSingles(selection, singles),
          ranges: [...others, { start: first, end: last }].sort((a, b) =>
            a.start.localeCompare(b.start),
          ),
        };
  return optionCount(result) > MAX_OPTIONS ? null : { anchor, first, last, alreadySaved, result };
}

/**
 * A day held as the first of a range whose last day is still to be chosen: the drag of that one
 * day. `null` for a day between the ends of a range.
 */
export function holdDay(selection: DateSelection, date: string): Drag | null {
  const drag = dragDays(selection, date, date);
  if (drag || rangeOn(selection, date)) return drag;
  // With every option taken a free day is held all the same, for a range that takes in dates of
  // their own; left there it stays free.
  return { anchor: date, first: date, last: date, alreadySaved: null, result: selection };
}

export function saveRange(selection: DateSelection, range: DateRange): DateSelection {
  const ranges = selection.ranges.filter((other) => !alike(other, range));
  if (ranges.length === selection.ranges.length) return selection;
  const saved = [...selection.saved, range].sort(
    (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end),
  );
  return { ...selection, ranges, saved };
}

export function removeSaved(selection: DateSelection, range: DateRange): DateSelection {
  return { ...selection, saved: selection.saved.filter((other) => !alike(other, range)) };
}

export function withTimes(selection: DateSelection, date: string, times: DayTimes): DateSelection {
  if (!selection.timed || !selection.singles.includes(date)) return selection;
  const others = Object.entries(selection.times).filter(([day]) => day !== date);
  const entries = timesOf(times).length > 0 ? [...others, [date, times] as const] : others;
  return { ...selection, times: Object.fromEntries(entries) };
}

/**
 * Asked for no longer, the times marked are forgotten: asking again starts from none and never
 * brings back more options than the event takes.
 */
export function withTimesAsked(selection: DateSelection, asked: boolean): DateSelection {
  return asked ? { ...selection, timed: true } : { ...selection, timed: false, times: {} };
}

export function withoutDates(selection: DateSelection): DateSelection {
  return { ...NO_DATES, timed: selection.timed };
}

export function optionCount(selection: DateSelection): number {
  const days = selection.singles.reduce(
    (sum, date) => sum + optionsOf(selection.times[date] ?? NO_TIMES),
    0,
  );
  return days + selection.ranges.length + selection.saved.length;
}

export function proposedOptions(selection: DateSelection): ProposedOption[] {
  const days = selection.singles.flatMap((date): ProposedOption[] => {
    const dates = { kind: 'single', date } as const;
    const times = timesOf(selection.times[date] ?? NO_TIMES);
    return times.length === 0 ? [{ dates, time: null }] : times.map((time) => ({ dates, time }));
  });
  const ranges = [...selection.ranges, ...selection.saved].map(
    ({ start, end }): ProposedOption => ({ dates: { kind: 'range', start, end }, time: null }),
  );
  return [...days, ...ranges];
}

export function selectionOf(options: readonly ProposedOption[], timed = false): DateSelection {
  const singles: string[] = [];
  let ranges: readonly DateRange[] = [];
  let saved: readonly DateRange[] = [];
  const times = new Map<string, DayTimes>();

  for (const { dates, time } of options) {
    if (dates.kind === 'range') {
      const range = { start: dates.start, end: dates.end };
      if ([...ranges, ...saved].some((other) => alike(other, range))) continue;
      const shared =
        singles.some((single) => within(range, single)) ||
        ranges.some((other) => other.start <= range.end && range.start <= other.end);
      if (shared) saved = [...saved, range];
      else ranges = [...ranges, range];
      continue;
    }
    const over = ranges.find((range) => within(range, dates.date));
    if (over) {
      ranges = ranges.filter((range) => range !== over);
      saved = [...saved, over];
    }
    if (!singles.includes(dates.date)) singles.push(dates.date);
    const held = time && withTimeRead(times.get(dates.date) ?? NO_TIMES, time);
    if (held) times.set(dates.date, held);
  }

  return {
    singles: singles.sort(),
    ranges: [...ranges].sort((a, b) => a.start.localeCompare(b.start)),
    saved: [...saved].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)),
    times: Object.fromEntries(times),
    timed: timed || times.size > 0,
  };
}

export function isFull(selection: DateSelection): boolean {
  return optionCount(selection) >= MAX_OPTIONS;
}

export function asksForTimes(selection: DateSelection): boolean {
  return selection.timed && selection.singles.length > 0;
}

export function hasDates(selection: DateSelection): boolean {
  return optionCount(selection) > 0;
}

export function withoutDatesBefore(selection: DateSelection, day: string): DateSelection {
  const singles = selection.singles.filter((single) => single >= day);
  const ranges = selection.ranges.filter((range) => range.start >= day);
  const saved = selection.saved.filter((range) => range.start >= day);
  const same =
    singles.length === selection.singles.length &&
    ranges.length === selection.ranges.length &&
    saved.length === selection.saved.length;
  return same ? selection : { ...withSingles(selection, singles), ranges, saved };
}

export function firstMarked(selection: DateSelection): string | undefined {
  // A sort leaves what is not there last.
  return [selection.singles[0], selection.ranges[0]?.start].sort()[0];
}

export function rangeOn(selection: DateSelection, date: string): DateRange | undefined {
  return selection.ranges.find((range) => range.start <= date && date <= range.end);
}

function withSingles(selection: DateSelection, singles: readonly string[]): DateSelection {
  const times = Object.fromEntries(
    Object.entries(selection.times).filter(([date]) => singles.includes(date)),
  );
  return { ...selection, singles, times };
}

function alike(a: DateRange, b: DateRange): boolean {
  return a.start === b.start && a.end === b.end;
}

function within(range: DateRange, date: string): boolean {
  return range.start <= date && date <= range.end;
}

/** `anchor` is in none of `ranges`, which come in order. */
function reachedFrom(anchor: string, to: string, ranges: readonly DateRange[]): string {
  if (to < anchor) {
    const before = ranges.filter((range) => range.end < anchor).at(-1);
    return before && before.end >= to ? daysFrom(before.end, 1) : to;
  }
  const after = ranges.find((range) => range.start > anchor);
  return after && after.start <= to ? daysFrom(after.start, -1) : to;
}
