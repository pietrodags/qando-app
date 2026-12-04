import { deadlineClosing, type DeadlineProblem } from '@qando/domain';
import { changeManagedEvent } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export type DeadlineChange =
  | ManagedEventReading
  | { readonly status: 'already-confirmed' }
  | { readonly status: 'deadline-refused'; readonly problem: DeadlineProblem };

/**
 * The day may be earlier than the current deadline. A closed event reopens: voting is open until
 * the end of the new day.
 */
export async function changeDeadline(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  deadline: string,
  now: () => Date,
): Promise<DeadlineChange> {
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      if (event.confirmedOptionId !== null) return { status: 'already-confirmed' } as const;
      const chosen = deadlineClosing(deadline, event.timeZone, now());
      if (!chosen.ok) return { status: 'deadline-refused', problem: chosen.problem } as const;
      await change.setClosing(organizer, chosen.closing);
      return undefined;
    },
  );
}
