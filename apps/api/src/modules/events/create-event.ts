import type { EventCreated } from '@qando/contracts';
import {
  organizerNameProblem,
  validateNewEvent,
  type NewEvent,
  type NewEventInput,
  type NewEventProblem,
  type OrganizerNameProblem,
} from '@qando/domain';

export interface NewEvents {
  /**
   * Stores the event owned by the account, managed with the token given, with its options in
   * their order, two new links and its emails queued to the account, in one transaction: all of
   * it or nothing. The account takes the name, when one is given. Answers the links. When the
   * token already holds an event of the account (a repeated send, also one running at the same
   * time), nothing is stored and that event's links are answered; when it holds one of another
   * account, `taken`.
   */
  create(
    ownerId: string,
    managementToken: string,
    event: NewEvent,
    name: string | undefined,
  ): Promise<EventCreated | 'taken'>;
  /**
   * Stores the event as `create` does, for a client that sends no token of its own (an
   * assistant): the management token is made here and answered to no one. The account takes the
   * name only if it has none. An event of the account the same in everything it holds (title,
   * deadline, time zone, voting with or without names, note and options), created less than
   * `sameWithinMs` ago, is the same event, so nothing is stored and its links are answered; an
   * account with `atMost.count` events created less than `atMost.withinMs` ago, whatever created
   * them, stores nothing either, and is answered when the next one can be (`retryAt`).
   */
  createOnce(
    ownerId: string,
    event: NewEvent,
    name: string,
    rules: OnceRules,
  ): Promise<OnceStored | { readonly retryAt: Date }>;
  /** Empty while the account has none. */
  accountName(ownerId: string): Promise<string>;
}

export interface OnceStored {
  readonly links: EventCreated;
  /** The account's, which may not be the one sent. */
  readonly organizerName: string;
}

export interface OnceRules {
  readonly sameWithinMs: number;
  readonly atMost: { readonly count: number; readonly withinMs: number };
}

export type EventInput = NewEventInput & { readonly organizerName?: string | undefined };

type EventInputProblem = OrganizerNameProblem | NewEventProblem;

export type EventCreation =
  | { readonly status: 'created'; readonly links: EventCreated }
  | {
      readonly status: 'rejected';
      readonly problems: readonly (
        EventInputProblem | { readonly code: 'MANAGEMENT_TOKEN_TAKEN' }
      )[];
    };

export async function createEvent(
  newEvents: NewEvents,
  ownerId: string,
  managementToken: string,
  { organizerName, ...input }: EventInput,
  now: Date,
): Promise<EventCreation> {
  const checked = check(organizerName ?? (await newEvents.accountName(ownerId)), input, now);
  if (!checked.ok) return { status: 'rejected', problems: checked.problems };
  // Not the account's name just read: written back, it would undo a change made meanwhile.
  const name = organizerName?.trim();
  const stored = await newEvents.create(ownerId, managementToken, checked.event, name);
  if (stored === 'taken') {
    return { status: 'rejected', problems: [{ code: 'MANAGEMENT_TOKEN_TAKEN' }] };
  }
  return { status: 'created', links: stored };
}

function check(
  organizerName: string,
  input: NewEventInput,
  now: Date,
):
  | { readonly ok: true; readonly name: string; readonly event: NewEvent }
  | { readonly ok: false; readonly problems: readonly EventInputProblem[] } {
  const nameProblem = organizerNameProblem(organizerName);
  const validation = validateNewEvent(input, now);
  if (!nameProblem && validation.ok) {
    return { ok: true, name: organizerName.trim(), event: validation.event };
  }
  return {
    ok: false,
    problems: [
      ...(nameProblem ? [nameProblem] : []),
      ...(validation.ok ? [] : validation.problems),
    ],
  };
}

/** For an assistant that repeats a call, or runs in a loop. */
const assistantRules: OnceRules = {
  sameWithinMs: 10 * 60_000,
  atMost: { count: 10, withinMs: 60 * 60_000 },
};

export type OnceCreation =
  | (OnceStored & { readonly status: 'created'; readonly title: string })
  | { readonly status: 'rejected'; readonly problems: readonly EventInputProblem[] }
  | { readonly status: 'limited'; readonly retryAfterSeconds: number };

/** The name sent counts only for an account without one: an assistant never changes a name. */
export async function createEventOnce(
  newEvents: NewEvents,
  ownerId: string,
  { organizerName = '', ...input }: EventInput,
  now: Date,
): Promise<OnceCreation> {
  const checked = check((await newEvents.accountName(ownerId)) || organizerName, input, now);
  if (!checked.ok) return { status: 'rejected', problems: checked.problems };
  const { name, event } = checked;
  const stored = await newEvents.createOnce(ownerId, event, name, assistantRules);
  if ('retryAt' in stored) {
    const seconds = Math.ceil((stored.retryAt.getTime() - now.getTime()) / 1000);
    return { status: 'limited', retryAfterSeconds: Math.max(1, seconds) };
  }
  return { status: 'created', title: event.title, ...stored };
}
