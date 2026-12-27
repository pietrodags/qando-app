import { Service, signal } from '@angular/core';
import {
  type ProposedOption,
  type VoterIdentity,
  latestOptionDate,
  suggestedDeadline,
  titleProblem,
} from '@qando/domain';
import { newCapabilityToken } from '../../core/api/capability-token';
import { lastSignOut } from '../../core/auth/last-sign-out';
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
  readonly voterIdentity: VoterIdentity;
  /** Asked without a session only: the sign-in code goes to it. */
  readonly email: string;
}

export const NO_ENDING: EventEnding = {
  deadline: null,
  note: '',
  voterIdentity: 'named',
  email: '',
};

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
const VERSION = 8;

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

/** What a sign-out leaves of each part that says who is making the event. */
export const afterSignOut = {
  details: (details: EventDetails): EventDetails => ({
    ...details,
    organizerName: '',
    nameFor: '',
  }),
  ending: (ending: EventEnding): EventEnding => ({ ...ending, email: '' }),
  code: (): null => null,
};

export interface HalfMadeEvent {
  /** Its title as written, without the spaces around it; `null` while it has none. */
  readonly title: string | null;
}

export interface DraftedEvent {
  readonly title: string;
  readonly note: string;
  readonly voterIdentity: VoterIdentity;
  readonly options: ProposedOption[];
  readonly deadline: string;
}

interface Said {
  readonly event: DraftedEvent;
  readonly chosenDeadline: string | null;
}

/** Without the name and the email of who sent it: a sign-out takes them from the draft alone. */
interface Sent extends Said {
  readonly idempotencyKey: string;
  readonly phrase: string;
  readonly timed: boolean;
}

interface Kept {
  readonly version: number;
  /** As it was when the draft was kept; missing in one of an earlier version of the web. */
  readonly lastSignOut?: string | null;
  readonly draft: WizardDraft;
  readonly sent: readonly Sent[];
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
    const { sent, created } = keptOf(draft.id) ?? { sent: [], created: [] };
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
  toSend(draft: Pick<WizardDraft, 'id' | 'details' | 'dates' | 'ending'>): {
    readonly idempotencyKey: string;
    readonly event: DraftedEvent;
  } {
    const day = today();
    const said = saidBy(draft, day);
    const before = keptOf(draft.id);
    const idempotencyKey =
      before?.sent.find((sent) => sameEvent(sent, said, day))?.idempotencyKey ??
      `${draft.id}-${fingerprint(textOf(said.event))}`;
    if (before) {
      const sent = { ...said, idempotencyKey, ...besideTheEvent(before.draft) };
      // The last one first, to be found first: a new day may leave two events sent the same.
      store({ ...before, sent: [sent, ...before.sent] });
    }
    return { idempotencyKey, event: said.event };
  }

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
    const chosen =
      hasDates(dates) ||
      dates.timed ||
      ending.deadline !== null ||
      ending.voterIdentity !== NO_ENDING.voterIdentity;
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
  const said = saidBy(draft, day);
  const { phrase, timed } = besideTheEvent(draft);
  const isCreated = sent.some(
    (send) =>
      created.includes(send.idempotencyKey) &&
      send.phrase === phrase &&
      send.timed === timed &&
      sameEvent(send, said, day),
  );
  return isCreated ? null : draft;
}

function besideTheEvent({ phrase, dates }: WizardDraft): Pick<Sent, 'phrase' | 'timed'> {
  return { phrase: phrase.trim(), timed: dates.timed };
}

/**
 * The second comparison is for a new day, which takes away what has gone past and suggests another
 * deadline; the first, for the suggested deadline chosen by hand.
 */
function sameEvent(sent: Said, said: Said, day: string): boolean {
  return (
    textOf(sent.event) === textOf(said.event) ||
    textOf(leftOn(day, sent)) === textOf(leftOn(day, said))
  );
}

type Comparable = Omit<DraftedEvent, 'deadline'> & { readonly deadline: string | null };

function leftOn(day: string, { event, chosenDeadline }: Said): Comparable {
  const stillAhead = ({ dates }: ProposedOption): boolean =>
    (dates.kind === 'single' ? dates.date : dates.start) >= day;
  return {
    ...event,
    options: event.options.filter(stillAhead),
    deadline: chosenDeadline !== null && chosenDeadline >= day ? chosenDeadline : null,
  };
}

/** The same whatever the order of the options, which changes as a range marked is saved. */
function textOf(event: Comparable): string {
  const options = event.options.map((option) => JSON.stringify(option)).sort();
  return JSON.stringify({ ...event, options });
}

function saidBy(
  { details, dates, ending }: Pick<WizardDraft, 'details' | 'dates' | 'ending'>,
  day: string,
): Said {
  const options = proposedOptions(dates);
  const event = {
    title: details.title.trim(),
    note: ending.note.trim(),
    voterIdentity: ending.voterIdentity,
    options,
    deadline: deadlineOf(ending, options, day),
  };
  return { event, chosenDeadline: ending.deadline };
}

export function deadlineOf(
  ending: EventEnding,
  options: readonly ProposedOption[],
  day: string,
): string {
  return ending.deadline ?? suggestedDeadline(options, day);
}

function keptOf(id: string): Kept | null {
  const entry = kept();
  return entry?.draft.id === id ? entry : null;
}

function kept(): Kept | null {
  try {
    const found = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
    if (found?.version !== VERSION) return null;
    if ((found.lastSignOut ?? null) === lastSignOut()) return found;
    const { details, ending } = found.draft;
    const draft = {
      ...found.draft,
      details: afterSignOut.details(details),
      ending: afterSignOut.ending(ending),
      code: afterSignOut.code(),
    };
    return { ...found, draft };
  } catch {
    return null;
  }
}

function store(entry: Omit<Kept, 'version' | 'lastSignOut'>): void {
  try {
    const kept: Kept = { ...entry, version: VERSION, lastSignOut: lastSignOut() };
    sessionStorage.setItem(KEY, JSON.stringify(kept));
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
