import { newcomersTo, type ListedPerson, type PeopleProblem } from '@qando/domain';
import { changeManagedEvent, unlessOpen, type NotOpen } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export interface VotersToChange {
  /** The one the page shows, `EventVoterList.id`. */
  readonly listId: string;
  readonly add: readonly ListedPerson[];
  /** The IDs of who leaves; one that is not there is left out. */
  readonly remove: readonly string[];
}

export type VotersChange =
  | ManagedEventReading
  | NotOpen
  | { readonly status: 'voters-changed' }
  | { readonly status: 'voter-has-voted' }
  | { readonly status: 'voters-refused'; readonly problems: readonly PeopleProblem[] };

/**
 * Two devices that add somebody at once both count. Whoever joins the event joins its saved list
 * too, if the session's account keeps it; whoever leaves stays there.
 */
export async function changeVoters(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  { listId, add, remove }: VotersToChange,
  now: () => Date,
): Promise<VotersChange> {
  const { accountId } = credentials;
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      const notOpen = unlessOpen(event, now);
      if (notOpen) return notOpen;
      const { voterList } = event;
      if (voterList?.id !== listId) return { status: 'voters-changed' } as const;
      const leaving = new Set(remove);
      const staying = voterList.people.filter(({ id }) => !leaving.has(id));
      if (voterList.people.some(({ id, voted }) => voted && leaving.has(id))) {
        return { status: 'voter-has-voted' } as const;
      }
      const joining = newcomersTo(staying, add);
      if (joining.problems.length > 0) {
        return { status: 'voters-refused', problems: joining.problems } as const;
      }
      await change.setVoterList(organizer, {
        ...voterList,
        people: [...staying, ...joining.people],
      });
      if (accountId !== undefined) await change.savedLists.join(accountId, listId, joining.people);
      return undefined;
    },
  );
}
