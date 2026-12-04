import {
  actingOrganizer,
  type ManagedEvents,
  type ManagementCredentials,
  type ManagementRefusal,
} from './managed-events.js';

export type EventCancellation =
  { readonly status: 'deleted'; readonly title: string } | ManagementRefusal;

/** An event is cancelled in any state. */
export async function cancelEvent(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
): Promise<EventCancellation> {
  const access = await actingOrganizer(managedEvents, participationId, credentials);
  if (access.status !== 'granted') return access;
  const title = await managedEvents.cancel(access.organizer);
  // Another request cancelled it since the check (a second tab, an agent's retry), or the
  // scheduled deletion deleted it: answered as a later request would be.
  return title === undefined
    ? cancelEvent(managedEvents, participationId, credentials)
    : { status: 'deleted', title };
}
