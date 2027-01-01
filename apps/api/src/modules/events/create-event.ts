import type { EventCreated } from '@qando/contracts/management';
import {
  organizerNameProblem,
  validateNewEvent,
  type NewEvent,
  type NewEventInput,
  type NewEventProblem,
  type OrganizerNameProblem,
} from '@qando/domain';

/**
 * Storing an event gives its account the name sent only if the account has none by then: the
 * caller may have read it, or been given it, before the account changed it.
 */
export interface NewEvents {
  /**
   * Stores the event owned by the account, managed with the token given, with its options in
   * their order, two new links and its emails queued to the account, in one transaction: all of
   * it or nothing. Answers the links. When the account already sent an event with the same
   * idempotency key, or the token already holds an event of the account (a repeated send, also one
   * running at the same time), nothing is stored and that event is answered; when the token holds
   * one of another account, `taken`.
   */
  create(
    ownerId: string,
    sending: EventSending,
    event: NewEvent,
    name: string,
  ): Promise<EventCreated | 'taken'>;
  /** The event the account already sent with the same idempotency key. */
  sentBefore(ownerId: string, sending: EventSending): Promise<EventCreated | undefined>;
  /**
   * Stores the event as `create` does, for a client that sends no token of its own (an
   * assistant): the management token is made here and answered to no one. An event of the account
   * the same in everything it holds (title, deadline, time zone, what it asks of its voters, note
   * and options), created less than `sameWithinMs` ago, is the same event, so nothing is stored
   * and its links are answered; an account with `atMost.count` events created less than
   * `atMost.withinMs` ago, whatever created them, stores nothing either, and is answered when the
   * next one can be (`retryAt`).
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

export interface EventSending {
  readonly managementToken: string;
  readonly idempotencyKey?: string | undefined;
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
  sending: EventSending,
  input: EventInput,
  now: Date,
): Promise<EventCreation> {
  const checked = await check(newEvents, ownerId, input, now);
  if (!checked.ok) {
    // Valid when it was stored: its deadline or a date of its own may have gone past since.
    const before = await newEvents.sentBefore(ownerId, sending);
    if (before) return { status: 'created', links: before };
    return { status: 'rejected', problems: checked.problems };
  }
  const { name, event } = checked;
  const stored = await newEvents.create(ownerId, sending, event, name);
  if (stored === 'taken') {
    return { status: 'rejected', problems: [{ code: 'MANAGEMENT_TOKEN_TAKEN' }] };
  }
  return { status: 'created', links: stored };
}

async function check(
  newEvents: NewEvents,
  ownerId: string,
  { organizerName = '', ...input }: EventInput,
  now: Date,
): Promise<
  | { readonly ok: true; readonly name: string; readonly event: NewEvent }
  | { readonly ok: false; readonly problems: readonly EventInputProblem[] }
> {
  const name = (await newEvents.accountName(ownerId)) || organizerName;
  const nameProblem = organizerNameProblem(name);
  const validation = validateNewEvent(input, now);
  if (!nameProblem && validation.ok) {
    return { ok: true, name: name.trim(), event: validation.event };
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

export async function createEventOnce(
  newEvents: NewEvents,
  ownerId: string,
  input: EventInput,
  now: Date,
): Promise<OnceCreation> {
  const checked = await check(newEvents, ownerId, input, now);
  if (!checked.ok) return { status: 'rejected', problems: checked.problems };
  const { name, event } = checked;
  const stored = await newEvents.createOnce(ownerId, event, name, assistantRules);
  if ('retryAt' in stored) {
    const seconds = Math.ceil((stored.retryAt.getTime() - now.getTime()) / 1000);
    return { status: 'limited', retryAfterSeconds: Math.max(1, seconds) };
  }
  return { status: 'created', title: event.title, ...stored };
}
