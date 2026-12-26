import { Service, signal } from '@angular/core';
import { latestOptionDate, titleProblem } from '@qando/domain';
import { newCapabilityToken } from '../../core/api/capability-token';
import {
  type DateSelection,
  NO_DATES,
  asksForTimes,
  hasDates,
  proposedOptions,
  withoutDatesBefore,
} from './date-selection';
import { monthOf, monthWithin } from './month-grid';
import { today } from './today';

export interface EventDetails {
  readonly organizerName: string;
  /** The email of the account that name was typed for: no other finds it in its field. */
  readonly nameFor: string;
  readonly title: string;
}

export interface EventEnding {
  /** The deadline the organizer chose, `YYYY-MM-DD`; `null` while it is the suggested one. */
  readonly deadline: string | null;
  readonly note: string;
  readonly anonymous: boolean;
  /** Asked without a session only: the sign-in code goes to it. */
  readonly email: string;
}

export const NO_ENDING: EventEnding = { deadline: null, note: '', anonymous: false, email: '' };

export interface CodeWait {
  readonly email: string;
  /** When another code may be asked, in milliseconds since the epoch. */
  readonly resendAt: number;
  readonly sessionExpired: boolean;
}

export interface WizardDraft {
  /** At random: the same event made again from another draft is another one. */
  readonly id: string;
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
const VERSION = 7;

export function newDraft(): WizardDraft {
  return {
    id: newCapabilityToken(),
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

export interface HalfMadeEvent {
  /** Its title as written, without the spaces around it; `null` while it has none. */
  readonly title: string | null;
}

interface Kept {
  readonly version: number;
  readonly draft: WizardDraft;
  /** What the draft held as each event was created from it, as `madeOf` writes it. */
  readonly created: readonly string[];
}

/**
 * The draft of the wizard, one per tab. A page that leaves the wizard before its event is answered
 * keeps it, and so may another one that opened it meanwhile: once `created` is told, it is a draft
 * no more, wherever it is kept from, until something is written or chosen in it.
 */
@Service()
export class WizardDrafts {
  private readonly creationCount = signal(0);
  /** Grows with each event created, also when its wizard was left before the answer. */
  readonly creations = this.creationCount.asReadonly();

  /** The draft kept, without what has gone past since, or a new one. */
  opening(): WizardDraft {
    const draft = keptDraft();
    return draft ? asOf(draft, today()) : newDraft();
  }

  keep(draft: WizardDraft): void {
    const before = kept();
    store({ draft, created: before?.draft.id === draft.id ? before.created : [] });
  }

  forget(): void {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // A storage that refuses to be used kept nothing.
    }
  }

  /** `draft` is as it was sent: the one kept may have changed since. */
  created(draft: WizardDraft): void {
    const before = kept();
    if (before?.draft.id === draft.id) {
      store({ draft: before.draft, created: [...before.created, madeOf(draft)] });
    }
    this.creationCount.update((count) => count + 1);
  }

  /** Read in a `computed`, it follows the events created, not what is kept meanwhile. */
  halfMade(): HalfMadeEvent | null {
    this.creations();
    const draft = keptDraft();
    if (draft === null) return null;
    const { details, dates, phrase, ending } = asOf(draft, today());
    // Not the organizer's name: with nothing else, there is no event to lose.
    const written = [details.title, phrase, ending.note, ending.email].some(
      (text) => text.trim() !== '',
    );
    const chosen = hasDates(dates) || dates.timed || ending.deadline !== null || ending.anonymous;
    if (!written && !chosen) return null;
    const title = details.title.trim();
    return { title: title === '' ? null : title };
  }
}

function keptDraft(): WizardDraft | null {
  const { draft, created } = kept() ?? {};
  return draft && !created?.includes(madeOf(draft)) ? draft : null;
}

function madeOf(draft: WizardDraft): string {
  return JSON.stringify([eventOf(draft), draft.phrase.trim(), draft.dates.timed]);
}

function eventOf({ details, dates, ending }: WizardDraft): unknown[] {
  const { deadline, note, anonymous } = ending;
  return [details.title.trim(), proposedOptions(dates), deadline, note.trim(), anonymous];
}

function kept(): Kept | null {
  try {
    const found = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
    return found?.version === VERSION ? found : null;
  } catch {
    return null;
  }
}

function store(entry: Omit<Kept, 'version'>): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ version: VERSION, ...entry }));
  } catch {
    // Nothing kept: the page still holds the wizard.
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

/**
 * What the API knows the event of a draft by when it is sent again: another one once the organizer
 * changes the event, the same whatever day it is sent, though the deadline suggested is another. It
 * opens nothing, so the draft may stay in the browser after a sign-out.
 */
export function idempotencyKeyOf(draft: WizardDraft): string {
  return `${draft.id}-${fingerprint(JSON.stringify(eventOf(draft)))}`;
}

/** 53 bits (cyrb53): only the events of one draft are told apart by it. */
function fingerprint(text: string): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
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
