export const MAX_OPTIONS = 60;

/** The last day an event created on `today` can propose; both as `YYYY-MM-DD`. */
export function latestOptionDate(today: string): string {
  const nextYear = String(Number(today.slice(0, 4)) + 1);
  const monthAndDay = today.slice(4);
  // The year after a leap year never has a 29 February.
  return `${nextYear}${monthAndDay === '-02-29' ? '-02-28' : monthAndDay}`;
}

/** Calendar dates as `YYYY-MM-DD`, in the event's time zone; a range includes both ends. */
export type OptionDates =
  | { readonly kind: 'single'; readonly date: string }
  | { readonly kind: 'range'; readonly start: string; readonly end: string };

/** Clock times as `HH:MM`; a range stays within the day. */
export type OptionTime =
  | { readonly kind: 'single'; readonly at: string }
  | { readonly kind: 'range'; readonly start: string; readonly end: string };

export interface ProposedOption {
  readonly dates: OptionDates;
  /** Null for the whole day, or days. */
  readonly time: OptionTime | null;
}

type OptionFault =
  | 'DATE_PAST'
  | 'DATE_TOO_FAR'
  | 'DATE_RANGE_DEGENERATE'
  | 'TIME_ON_DATE_RANGE'
  | 'TIME_OFF_QUARTER'
  | 'TIME_RANGE_DEGENERATE'
  | 'TIME_RANGE_WITHIN_ONE_HOUR'
  /** The whole day of a date that another option gives a time: a date is one or the other. */
  | 'WHOLE_DAY_WITH_TIMES'
  | 'DUPLICATE';

export type OptionProblem =
  | { readonly code: 'NO_OPTIONS' }
  | { readonly code: 'TOO_MANY_OPTIONS' }
  | { readonly code: OptionFault; readonly index: number };

export type OptionsValidation =
  | { readonly ok: true; readonly options: readonly ProposedOption[] }
  | { readonly ok: false; readonly problems: readonly OptionProblem[] };

/**
 * Checks the options proposed for an event on `today` (a calendar date in the event's time zone)
 * and lists every problem at once: those of the list, then each option's in the list's order.
 * Options may overlap, but a whole day is refused on a date that another option gives a time. Dates
 * and times must be well formed.
 *
 * Valid options are given back in the order every page and email shows them (`keyOf`).
 */
export function validateOptions(
  options: readonly ProposedOption[],
  today: string,
): OptionsValidation {
  const problems: OptionProblem[] = [];
  if (options.length === 0) problems.push({ code: 'NO_OPTIONS' });
  if (options.length > MAX_OPTIONS) problems.push({ code: 'TOO_MANY_OPTIONS' });

  const latest = latestOptionDate(today);
  const datesWithTimes = new Set(
    options.flatMap(({ dates, time }) => (dates.kind === 'single' && time ? [dates.date] : [])),
  );
  const keyed = options.map((option) => ({ key: keyOf(option), option }));
  const seen = new Set<string>();
  keyed.forEach(({ key, option: { dates, time } }, index) => {
    const faults = [...dateFaults(dates, today, latest), ...timeFaults(dates, time)];
    if (dates.kind === 'single' && !time && datesWithTimes.has(dates.date)) {
      faults.push('WHOLE_DAY_WITH_TIMES');
    }
    if (seen.has(key)) faults.push('DUPLICATE');
    seen.add(key);
    problems.push(...faults.map((code) => ({ code, index })));
  });
  if (problems.length > 0) return { ok: false, problems };

  // No two valid options have the same key.
  keyed.sort((a, b) => (a.key < b.key ? -1 : 1));
  return { ok: true, options: keyed.map(({ option }) => option) };
}

function dateFaults(dates: OptionDates, today: string, latest: string): OptionFault[] {
  const [first, last] =
    dates.kind === 'single' ? [dates.date, dates.date] : [dates.start, dates.end];
  const faults: OptionFault[] = [];
  if (first < today) faults.push('DATE_PAST');
  if (last > latest) faults.push('DATE_TOO_FAR');
  if (dates.kind === 'range' && last <= first) faults.push('DATE_RANGE_DEGENERATE');
  return faults;
}

function timeFaults(dates: OptionDates, time: OptionTime | null): OptionFault[] {
  if (!time) return [];
  const [start, end] = time.kind === 'single' ? [time.at, time.at] : [time.start, time.end];
  const faults: OptionFault[] = [];
  if (dates.kind === 'range') faults.push('TIME_ON_DATE_RANGE');
  if (!onQuarter(start) || !onQuarter(end)) faults.push('TIME_OFF_QUARTER');
  if (time.kind === 'range' && end <= start) faults.push('TIME_RANGE_DEGENERATE');
  else if (withinOneHour(time)) faults.push('TIME_RANGE_WITHIN_ONE_HOUR');
  return faults;
}

/** Whether a clock time (`HH:MM`) is on a quarter of its hour, as an option's time must be. */
export function onQuarter(time: string): boolean {
  return Number(time.slice(3)) % 15 === 0;
}

/**
 * Whether a time range starts and ends within the same clock hour (20:15–20:45, not 20:30–21:00):
 * the hours a day is shown in cannot hold one, as a range is drawn from the hour it starts in to a
 * later one, so no option has one (`validateOptions`) and a reading leaves it out.
 */
export function withinOneHour(time: OptionTime): boolean {
  return time.kind === 'range' && time.start.slice(0, 2) === time.end.slice(0, 2);
}

/**
 * Whether two options are on the same days at the same time, whatever else they carry (a stored
 * option's ID).
 */
export function sameOption(a: ProposedOption, b: ProposedOption): boolean {
  return keyOf(a) === keyOf(b);
}

/**
 * What an option says, as a text of its own: two options with the same key are alike, and the keys
 * in alphabetical order put the options in theirs, as every part before the last, the end, is as
 * long in every key. By first day, then by start (0:00 without a time), then a day or a time (0), a
 * range of days (1) and a time range (2), then by end.
 */
function keyOf({ dates, time }: ProposedOption): string {
  const start = !time ? '00:00' : time.kind === 'single' ? time.at : time.start;
  const end = !time ? '' : time.kind === 'single' ? 'at' : time.end;
  return dates.kind === 'range'
    ? `${dates.start} ${start} 1 ${dates.end} ${end}`
    : `${dates.date} ${start} ${time?.kind === 'range' ? 2 : 0} ${end}`;
}
