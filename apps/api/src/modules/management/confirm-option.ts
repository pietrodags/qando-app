import { decisionFacts, factsWritten, type DecisionFacts } from '@qando/domain';
import { changeManagedEvent } from './change-managed-event.js';
import type {
  ActingOrganizer,
  EventChange,
  LockedEvent,
  ManagedEvents,
  ManagementCredentials,
} from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export type Confirmation =
  | ManagedEventReading
  | { readonly status: 'already-confirmed' }
  | { readonly status: 'options-changed' };

export type ConfirmationAsAsked = Confirmation | { readonly status: 'facts-changed' };

/**
 * Allowed before or after the deadline. The confirmed option sent again (a retry after a lost
 * answer) answers the event as the first time.
 */
export function confirmOption(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  optionId: string,
  now: () => Date,
): Promise<Confirmation> {
  return confirming(managedEvents, participationId, credentials, optionId, now);
}

/**
 * As `confirmOption`, once the organizer said yes to a question asked from `asked` (the
 * assistant's first answer): only while the event's facts are still those.
 */
export function confirmAsAsked(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  optionId: string,
  asked: DecisionFacts,
  now: () => Date,
): Promise<ConfirmationAsAsked> {
  return confirming(
    managedEvents,
    participationId,
    credentials,
    optionId,
    now,
    async (event, change, organizer) => {
      const facts = decisionFacts(event.optionIds, await change.votes(organizer), event, now());
      return sameFacts(facts, asked) ? undefined : ({ status: 'facts-changed' } as const);
    },
  );
}

function confirming<Refusal>(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  optionId: string,
  now: () => Date,
  check?: (
    event: LockedEvent,
    change: EventChange,
    organizer: ActingOrganizer,
  ) => Promise<Refusal | undefined>,
) {
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      if (event.confirmedOptionId !== null) {
        return event.confirmedOptionId === optionId
          ? undefined
          : ({ status: 'already-confirmed' } as const);
      }
      if (!event.optionIds.includes(optionId)) return { status: 'options-changed' } as const;
      const refusal = await check?.(event, change, organizer);
      if (refusal !== undefined) return refusal;
      await change.confirm(organizer, optionId);
      return undefined;
    },
  );
}

const sameFacts = (a: DecisionFacts, b: DecisionFacts): boolean =>
  factsWritten(a) === factsWritten(b);
