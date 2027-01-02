import { changeManagedEvent } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

/** Whatever the event's state, and also for somebody no longer on its list, whom it then lacks. */
export async function markLinkSent(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  voterId: string,
  now: () => Date,
): Promise<ManagedEventReading> {
  return changeManagedEvent<never>(
    managedEvents,
    participationId,
    credentials,
    now,
    async (_event, change, organizer) => {
      await change.markLinkSent(organizer, voterId);
      return undefined;
    },
  );
}
