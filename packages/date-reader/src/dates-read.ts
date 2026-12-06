// Dates are calendar values (YYYY-MM-DD) and times clock values (HH:MM), with no zone; a
// fragment is the words of the phrase quoted.

export type ReadDates =
  { kind: 'single'; date: string } | { kind: 'range'; start: string; end: string };

/** `nextDay`: the range ends on the day after it starts. */
export type ClockTime =
  { kind: 'single'; at: string } | { kind: 'range'; start: string; end: string; nextDay?: true };

/**
 * The time of an option. `question`: the half of the day was not said, and the time is one of
 * the two readings of that question (its place in `questions`), for the organizer to pick.
 */
export type ReadTime = ClockTime | { kind: 'question'; question: number };

/** `time` is null for a whole day or a range of days. */
export interface ReadOption {
  dates: ReadDates;
  time: ReadTime | null;
}

export interface TimeQuestion {
  fragment: string;
  dates: string[];
  morning: ClockTime;
  afternoon: ClockTime;
}

export type NoticeKind = ReadNotice['kind'];

/**
 * One thing the organizer is told about a fragment of the phrase.
 *
 * About days that are marked (`dates`: the first day of each option the fragment speaks of;
 * none when a vague time was said of no day):
 * - `timeUnclear`: the time was not understood, the day is kept;
 * - `tooLate`: the time range ends too far into the next day (`LATEST_END` in `calendar.ts`),
 *   the day is kept with no time;
 * - `dayNotWritten`: midnight said of a day is 00:00 of the next one, the day marked;
 *   `written` says whether the phrase wrote a date ("el 20 de junio") or not (a weekday,
 *   "mañana"), for the words the notice names the day with.
 *
 * About what gave no option (`fragment` is absent when the notice speaks of the whole phrase):
 * - `unclear`: not understood;
 * - `mismatch`: something does not fit, a date that does not exist;
 * - `past`: a date already past;
 * - `pastTime`: a time of today already past;
 * - `horizon`: beyond the domain's `latestOptionDate`; a range that crosses it is kept up to it;
 * - `tooMany`: above the domain's `MAX_OPTIONS`; nothing is marked.
 */
export type ReadNotice =
  | { kind: 'timeUnclear' | 'tooLate'; fragment: string; dates: string[] }
  | { kind: 'dayNotWritten'; fragment: string; dates: string[]; written: 'weekday' | 'date' }
  | { kind: 'unclear' | 'mismatch' | 'past' | 'horizon'; fragment?: string }
  | { kind: 'pastTime'; fragment: string }
  | { kind: 'tooMany' };

export interface DatesRead {
  /**
   * The options, in the phrase's order; none with `tooMany`, or when no date said gives one (the
   * notices say why).
   */
  options: ReadOption[];
  /**
   * One question per distinct time whose half of the day was not said, on the days both halves are
   * still to come, in the phrase's order.
   */
  questions: TimeQuestion[];
  /** In the phrase's order: one per fragment and kind (and `written`), its dates gathered. */
  notices: ReadNotice[];
}
