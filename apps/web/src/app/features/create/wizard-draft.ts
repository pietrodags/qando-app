import { Service, signal } from '@angular/core';
import {
  type ProposedOption,
  latestOptionDate,
  suggestedDeadline,
  titleProblem,
} from '@qando/domain';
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

/** What a draft says of its event, as it is sent. */
export interface DraftedEvent {
  readonly title: string;
  readonly note: string;
  readonly anonymous: boolean;
  readonly options: ProposedOption[];
  readonly deadline: string;
}

interface Sent {
  readonly idempotencyKey: string;
  readonly draft: WizardDraft;
  /** The deadline suggested is another one each day. */
  readonly day: string;
}

interface Kept {
  readonly version: number;
  readonly draft: WizardDraft;
  /** The last one first. */
  readonly sent: readonly Sent[];
  /** The idempotency keys of the events created from the draft. */
  readonly created: readonly string[];
}

/**
 * The draft of the wizard, one per tab. A page that leaves the wizard before its event is answered
 * keeps it, and so may another one that opened it meanwhile: once `created` is told, it is a draft
 * no more, wherever it is kept from, until its event, its phrase or `timed` changes.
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
    const { sent, created } = keptOf(draft) ?? { sent: [], created: [] };
    store({ draft, sent, created });
  }

  forget(): void {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // A storage that refuses to be used kept nothing.
    }
  }

  /**
   * To be asked before each send, today's. The API knows by the key an event sent again: the same
   * one until the organizer changes the event, also when what changed is only what a new day takes
   * away or suggests. It opens nothing, so it may stay in the browser after a sign-out.
   */
  toSend(draft: WizardDraft): { readonly idempotencyKey: string; readonly event: DraftedEvent } {
    const day = today();
    const event = eventOf(draft, day);
    const before = keptOf(draft);
    const idempotencyKey =
      before?.sent.find((sent) => sameEvent(sent, draft, day))?.idempotencyKey ??
      `${draft.id}-${fingerprint(JSON.stringify(event))}`;
    if (before) store({ ...before, sent: [{ idempotencyKey, draft, day }, ...before.sent] });
    return { idempotencyKey, event };
  }

  /** Told also once the wizard was left. */
  created(idempotencyKey: string): void {
    const before = kept();
    if (before) store({ ...before, created: [...before.created, idempotencyKey] });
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
  const entry = kept();
  if (entry === null) return null;
  const { draft, sent, created } = entry;
  const day = today();
  const isCreated = sent.some(
    (send) =>
      created.includes(send.idempotencyKey) &&
      sameEvent(send, draft, day) &&
      alike(besideTheEvent(send.draft), besideTheEvent(draft)),
  );
  return isCreated ? null : draft;
}

function besideTheEvent({ phrase, dates }: WizardDraft): unknown {
  return [phrase.trim(), dates.timed];
}

/** Whether `draft`, on `day`, still says the event sent, in what was chosen or in what is sent. */
function sameEvent(sent: Sent, draft: WizardDraft, day: string): boolean {
  return (
    alike(chosenIn(asOf(sent.draft, day)), chosenIn(asOf(draft, day))) ||
    alike(eventOf(sent.draft, sent.day), eventOf(draft, day))
  );
}

function chosenIn({ details, dates, ending }: WizardDraft): Omit<DraftedEvent, 'deadline'> & {
  readonly deadline: string | null;
} {
  return {
    title: details.title.trim(),
    note: ending.note.trim(),
    anonymous: ending.anonymous,
    options: proposedOptions(dates),
    deadline: ending.deadline,
  };
}

function eventOf(draft: WizardDraft, day: string): DraftedEvent {
  const chosen = chosenIn(draft);
  return { ...chosen, deadline: chosen.deadline ?? suggestedDeadline(chosen.options, day) };
}

function alike(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** What is kept of that very draft, not of another one. */
function keptOf({ id }: WizardDraft): Kept | null {
  const entry = kept();
  return entry?.draft.id === id ? entry : null;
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
