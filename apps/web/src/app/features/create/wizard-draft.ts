import { latestOptionDate, titleProblem } from '@qando/domain';
import type { ManagementTokens } from '../../core/auth/management-tokens';
import {
  type DateSelection,
  NO_DATES,
  asksForTimes,
  hasDates,
  withoutDatesBefore,
} from './date-selection';
import { monthOf, monthWithin } from './month-grid';
import { today } from './today';
import { type CodeWait, type EventEnding, NO_ENDING } from './wizard-finish';

export interface EventDetails {
  readonly organizerName: string;
  /** The email of the account that name was typed for: no other finds it in its field. */
  readonly nameFor: string;
  readonly title: string;
}

export interface WizardDraft {
  readonly step: number;
  /** Step 3 shows the summary of the times instead of the times themselves. */
  readonly summary: boolean;
  readonly details: EventDetails;
  readonly dates: DateSelection;
  readonly phrase: string;
  /** The month the calendar shows, as `YYYY-MM`. */
  readonly month: string;
  readonly ending: EventEnding;
  readonly code: CodeWait | null;
}

const KEY = 'qando.wizardDraft';

/**
 * Raise it whenever a draft of the shape before would be misread, so that a tab still holding one
 * opens a new wizard instead.
 */
const VERSION = 6;

export function newDraft(): WizardDraft {
  return {
    step: 1,
    summary: false,
    details: { organizerName: '', nameFor: '', title: '' },
    dates: NO_DATES,
    phrase: '',
    month: monthOf(today()),
    ending: NO_ENDING,
    code: null,
  };
}

export function openingDraft(): WizardDraft {
  const draft = keptDraft();
  return draft ? asOf(draft, today()) : newDraft();
}

export function keepDraft(draft: WizardDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ version: VERSION, draft }));
  } catch {
    // Nothing kept: the page still holds the wizard.
  }
}

export interface HalfMadeEvent {
  /** Its title as written, without the spaces around it; `null` while it has none. */
  readonly title: string | null;
}

export function halfMadeEvent(): HalfMadeEvent | null {
  const kept = keptDraft();
  if (kept === null) return null;
  const { details, dates, phrase, ending } = asOf(kept, today());
  // Not the organizer's name: with nothing else, there is no event to lose.
  const written = [details.title, phrase, ending.note, ending.email].some(
    (text) => text.trim() !== '',
  );
  const chosen = hasDates(dates) || dates.timed || ending.deadline !== null || ending.anonymous;
  if (!written && !chosen) return null;
  const title = details.title.trim();
  return { title: title === '' ? null : title };
}

/** The draft as it is kept now, to tell later whether it has changed. */
export function draftKept(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** The event made next is another one, even if it is the same: it takes a token of its own. */
export function forgetDraft(tokens: ManagementTokens): void {
  tokens.forgetSent();
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // A storage that refuses to be used kept nothing.
  }
}

function keptDraft(): WizardDraft | null {
  try {
    const kept = JSON.parse(draftKept() ?? 'null') as {
      version?: unknown;
      draft?: WizardDraft;
    } | null;
    return kept?.version === VERSION ? (kept.draft ?? null) : null;
  } catch {
    return null;
  }
}

function asOf(draft: WizardDraft, first: string): WizardDraft {
  const dates = withoutDatesBefore(draft.dates, first);
  const { deadline } = draft.ending;
  const step = stepFor(draft.step, draft.details, dates);
  return {
    ...draft,
    step,
    code: step === lastStepOf(dates) ? draft.code : null,
    dates,
    month: monthWithin(draft.month, { first, last: latestOptionDate(first) }),
    ending: { ...draft.ending, deadline: deadline !== null && deadline < first ? null : deadline },
  };
}

export function lastStepOf(dates: DateSelection): number {
  return asksForTimes(dates) ? 4 : 3;
}

function stepFor(step: number, details: EventDetails, dates: DateSelection): number {
  // The name is asked in the last step: step 1 is done once the title is.
  if (titleProblem(details.title)) return 1;
  if (!hasDates(dates)) return Math.min(step, 2);
  return Math.min(step, lastStepOf(dates));
}
