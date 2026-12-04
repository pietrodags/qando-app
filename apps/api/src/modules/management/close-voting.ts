import { closingNow } from '@qando/domain';
import { changeManagedEvent } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export type VotingClosure = ManagedEventReading | { readonly status: 'already-confirmed' };

/**
 * On an event already closed (by its deadline, another tab, a retry) it changes nothing and
 * answers the event: the closing stays the real one and no second email goes.
 */
export async function closeVoting(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  now: () => Date,
): Promise<VotingClosure> {
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      if (event.confirmedOptionId !== null) return { status: 'already-confirmed' } as const;
      const closing = closingNow(event, now());
      if (closing) await change.setClosing(organizer, closing);
      return undefined;
    },
  );
}
