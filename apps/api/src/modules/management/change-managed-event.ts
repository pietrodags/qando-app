import { currentState, type StoredEventState } from '@qando/domain';
import {
  actingOrganizer,
  refusalSinceTheCheck,
  type ActingOrganizer,
  type EventChange,
  type LockedEvent,
  type ManagedEvents,
  type ManagementCredentials,
} from './managed-events.js';
import { readAsOrganizer, type ManagedEventReading } from './read-managed-event.js';

const gone: unique symbol = Symbol();

/** Answers its own refusal, or nothing once it is done (changed, or nothing to change). */
type ManagedEventDecision<Refusal> = (
  event: LockedEvent,
  change: EventChange,
  organizer: ActingOrganizer,
) => Promise<Refusal | undefined>;

/**
 * A change answered with the event read again (`readAsOrganizer`) goes through here, so it keeps
 * only its own rules (`decide`), checked with the event locked.
 */
export async function changeManagedEvent<Refusal>(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  now: () => Date,
  decide: ManagedEventDecision<Refusal>,
): Promise<ManagedEventReading | Refusal> {
  const access = await actingOrganizer(managedEvents, participationId, credentials);
  if (access.status !== 'granted') return access;
  const { organizer } = access;

  const refusal = await managedEvents.change(async (change) => {
    const event = await change.lock(organizer);
    return event ? decide(event, change, organizer) : gone;
  });
  if (refusal === gone) return refusalSinceTheCheck(managedEvents, participationId, credentials);
  return refusal ?? readAsOrganizer(managedEvents, organizer, participationId, credentials, now);
}

export type NotOpen =
  { readonly status: 'already-confirmed' } | { readonly status: 'voting-closed' };

/**
 * Undefined while voting is open. Asked with the event locked: voting may have closed while the
 * request waited for it.
 */
export function unlessOpen(event: StoredEventState, now: () => Date): NotOpen | undefined {
  const state = currentState(event, now());
  if (state === 'open') return undefined;
  return { status: state === 'confirmed' ? 'already-confirmed' : 'voting-closed' };
}
