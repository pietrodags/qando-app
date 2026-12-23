import type { EventCreated } from '@qando/contracts';
import {
  validateNewEvent,
  type NewEvent,
  type NewEventInput,
  type NewEventProblem,
} from '@qando/domain';

/** Port to where new events are stored. */
export interface NewEvents {
  /**
   * Stores the event owned by the account, managed with the token given, with its options in
   * their order, two new links and its emails queued to the account, in one transaction: all of
   * it or nothing. An account without a name yet takes the event's organizer name, as accounts
   * are named by their first event. Answers the links. When the token already holds an event of
   * the account (a repeated send, also one running at the same time), nothing is stored and that
   * event's links are answered; when it holds one of another account, `taken`.
   */
  create(
    ownerId: string,
    managementToken: string,
    event: NewEvent,
  ): Promise<EventCreated | 'taken'>;
  /**
   * Stores the event as `create` does, for a client that sends no token of its own (an
   * assistant): the management token is made here and answered to no one. With the account
   * locked, so two calls at once wait for each other: an event of the account the same in
   * everything it holds (title, deadline, time zone, voting with or without names, note,
   * organizer name and options), created less than `sameWithinMs` ago, is the same event, so
   * nothing is stored and its links are answered; an account that created `atMost.count` events
   * less than `atMost.withinMs` ago stores nothing either, and is answered when the next one can
   * be (`retryAt`). Every event of the account counts, whatever created it.
   */
  createOnce(
    ownerId: string,
    event: NewEvent,
    rules: OnceRules,
  ): Promise<EventCreated | { readonly retryAt: Date }>;
  lastOrganizerName(ownerId: string): Promise<string | undefined>;
  /** `lastOrganizerName` or, before the first event, the account's own, if it has one. */
  proposedOrganizerName(ownerId: string): Promise<string | undefined>;
}

export interface OnceRules {
  readonly sameWithinMs: number;
  readonly atMost: { readonly count: number; readonly withinMs: number };
}

export type EventCreation =
  | { readonly status: 'created'; readonly links: EventCreated }
  | {
      readonly status: 'rejected';
      readonly problems: readonly (NewEventProblem | { readonly code: 'MANAGEMENT_TOKEN_TAKEN' })[];
    };

export async function createEvent(
  newEvents: NewEvents,
  ownerId: string,
  managementToken: string,
  input: NewEventInput,
  now: Date,
): Promise<EventCreation> {
  const validation = validateNewEvent(input, now);
  if (!validation.ok) return { status: 'rejected', problems: validation.problems };
  const stored = await newEvents.create(ownerId, managementToken, validation.event);
  if (stored === 'taken') {
    return { status: 'rejected', problems: [{ code: 'MANAGEMENT_TOKEN_TAKEN' }] };
  }
  return { status: 'created', links: stored };
}

/** For an assistant that repeats a call, or runs in a loop. */
const assistantRules: OnceRules = {
  sameWithinMs: 10 * 60_000,
  atMost: { count: 10, withinMs: 60 * 60_000 },
};

export type AssistantEventInput = Omit<NewEventInput, 'organizerName'> & {
  readonly organizerName?: string | undefined;
};

export type OnceCreation =
  | { readonly status: 'created'; readonly title: string; readonly links: EventCreated }
  | { readonly status: 'rejected'; readonly problems: readonly NewEventProblem[] }
  | { readonly status: 'limited'; readonly retryAfterSeconds: number };

/**
 * A name left out, or only spaces, is the organizer name of the account's last event, as the web
 * proposes it; an account without one is answered that the name is missing.
 */
export async function createEventOnce(
  newEvents: NewEvents,
  ownerId: string,
  input: AssistantEventInput,
  now: Date,
): Promise<OnceCreation> {
  const organizerName = input.organizerName?.trim()
    ? input.organizerName
    : ((await newEvents.lastOrganizerName(ownerId)) ?? '');
  const validation = validateNewEvent({ ...input, organizerName }, now);
  if (!validation.ok) return { status: 'rejected', problems: validation.problems };
  const stored = await newEvents.createOnce(ownerId, validation.event, assistantRules);
  if ('retryAt' in stored) {
    const seconds = Math.ceil((stored.retryAt.getTime() - now.getTime()) / 1000);
    return { status: 'limited', retryAfterSeconds: Math.max(1, seconds) };
  }
  return { status: 'created', title: validation.event.title, links: stored };
}
