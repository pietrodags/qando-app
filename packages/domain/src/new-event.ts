import { countCharacters } from './characters.js';
import { titleProblem, type TitleProblem } from './event-details.js';
import { deadlineProblem, type DeadlineProblem } from './deadline.js';
import { closingInstant } from './event-state.js';
import { localDate } from './local-date.js';
import { validateOptions, type OptionProblem, type ProposedOption } from './options.js';
import { voterIdentityOf, type VoterIdentity } from './voter-identity.js';

/** The longest note, in characters as people see them, once trimmed. */
export const NOTE_MAX_LENGTH = 150;

export interface NewEventInput {
  readonly title: string;
  /** Left out, empty or only spaces is no note. */
  readonly note?: string | undefined;
  /** IANA name the runtime knows, e.g. `Europe/Madrid`: today and the deadline are read in it. */
  readonly timeZone: string;
  /** Calendar date, `YYYY-MM-DD`: voting closes at its end in `timeZone`. */
  readonly deadline: string;
  readonly anonymous: boolean;
  /** Left out, it is what `anonymous` says; given, it decides alone. */
  readonly voterIdentity?: VoterIdentity | undefined;
  readonly options: readonly ProposedOption[];
}

export interface NewEvent {
  /** Trimmed, like the note. */
  readonly title: string;
  readonly note: string | null;
  readonly timeZone: string;
  readonly deadline: string;
  readonly closesAt: Date;
  readonly voterIdentity: VoterIdentity;
  /** In the order every page and email shows them (`validateOptions`). */
  readonly options: readonly ProposedOption[];
}

export type NewEventProblem =
  TitleProblem | OptionProblem | DeadlineProblem | { readonly code: 'NOTE_TOO_LONG' };

export type NewEventValidation =
  | { readonly ok: true; readonly event: NewEvent }
  | { readonly ok: false; readonly problems: readonly NewEventProblem[] };

/**
 * Checks a new event sent at `now` and lists every problem at once, always in this order: the
 * title's, the options', the deadline's, the note's.
 */
export function validateNewEvent(input: NewEventInput, now: Date): NewEventValidation {
  const today = localDate(now, input.timeZone);
  const options = validateOptions(input.options, today);
  const note = input.note?.trim() ?? '';
  const problems: NewEventProblem[] = [];
  const title = titleProblem(input.title);
  if (title) problems.push(title);
  if (!options.ok) problems.push(...options.problems);
  const deadline = deadlineProblem(input.deadline, today);
  if (deadline) problems.push(deadline);
  if (countCharacters(note) > NOTE_MAX_LENGTH) problems.push({ code: 'NOTE_TOO_LONG' });
  if (!options.ok || problems.length > 0) return { ok: false, problems };

  return {
    ok: true,
    event: {
      title: input.title.trim(),
      note: note === '' ? null : note,
      timeZone: input.timeZone,
      deadline: input.deadline,
      closesAt: closingInstant(input.deadline, input.timeZone),
      voterIdentity: voterIdentityOf(input),
      options: options.options,
    },
  };
}

const VOTING_DAYS = 7;

/**
 * The deadline suggested on `today`: a week ahead, or sooner so that voting ends before the first
 * option begins; never before today.
 */
export function suggestedDeadline(options: readonly ProposedOption[], today: string): string {
  const inAWeek = addDays(today, VOTING_DAYS);
  const first = firstOptionDay(options);
  const dayBefore = first === null ? inAWeek : addDays(first, -1);
  const sooner = dayBefore < inAWeek ? dayBefore : inAWeek;
  return sooner < today ? today : sooner;
}

/**
 * Whether voting, which closes at the end of `deadline`, would still be open once the first option
 * has begun: worth a warning, never refused.
 */
export function closesAfterFirstOption(
  deadline: string,
  options: readonly ProposedOption[],
): boolean {
  const first = firstOptionDay(options);
  return first !== null && deadline >= first;
}

export function firstOptionDay(options: readonly ProposedOption[]): string | null {
  const days = options.map(({ dates }) => (dates.kind === 'single' ? dates.date : dates.start));
  return days.length === 0 ? null : days.reduce((a, b) => (b < a ? b : a));
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
