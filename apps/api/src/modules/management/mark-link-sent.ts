import { changeManagedEvent } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

/** In any state of the event: voting may close between the sending and the mark. */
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
