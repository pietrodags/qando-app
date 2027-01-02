import type { EventVoterList } from '@qando/contracts/management';
import type { VoterList } from '@qando/contracts/voter-lists';
import { comparableName } from '@qando/domain';
import { changeManagedEvent, unlessOpen, type NotOpen } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials, VoterListToSet } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';
import { sameMembers } from './same-members.js';

export interface VotersToChoose {
  /** Null: anybody with the participation link votes. */
  readonly listId: string | null;
  readonly replacesVoterIds: readonly string[];
}

export type VotersChoice =
  | ManagedEventReading
  | NotOpen
  | { readonly status: 'list-not-found' }
  | { readonly status: 'list-not-allowed' }
  | { readonly status: 'votes-exist' }
  | { readonly status: 'voters-changed' };

export async function chooseVoters(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  { listId, replacesVoterIds }: VotersToChoose,
  now: () => Date,
): Promise<VotersChoice> {
  const { accountId } = credentials;
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      const kept =
        listId !== null && accountId !== undefined
          ? await change.savedLists.find(accountId, listId)
          : undefined;
      if (listId !== null && !kept) return { status: 'list-not-found' } as const;
      const chosen = kept ?? null;
      // Before anything else: a choice sent again, as no answer came, finds itself made, and
      // perhaps voting closed or votes cast since.
      if (isSame(event.voterList, chosen)) return undefined;
      if (event.voterIdentity !== 'named') return { status: 'list-not-allowed' } as const;
      const notOpen = unlessOpen(event, now);
      if (notOpen) return notOpen;
      if (event.othersVoted) return { status: 'votes-exist' } as const;
      const replaced = event.voterList?.people ?? [];
      if (
        !sameMembers(
          replaced.map(({ id }) => id),
          replacesVoterIds,
        )
      ) {
        return { status: 'voters-changed' } as const;
      }
      await change.setVoterList(organizer, chosen && inPlaceOf(replaced, chosen));
      return undefined;
    },
  );
}

function isSame(current: EventVoterList | null, chosen: VoterList | null): boolean {
  if (current === null || chosen === null) return current === chosen;
  const namesOf = (people: readonly { readonly name: string }[]) => people.map(({ name }) => name);
  return (
    current.id === chosen.id &&
    current.name === chosen.name &&
    sameMembers(namesOf(current.people), namesOf(chosen.people))
  );
}

/** Whoever is on both lists is the same person, whose link may have been sent. */
function inPlaceOf(replaced: EventVoterList['people'], { id, name, people }: VoterList) {
  const idsThere = new Map(replaced.map((person) => [comparableName(person.name), person.id]));
  return {
    id,
    name,
    people: people.map((person) => ({
      id: idsThere.get(comparableName(person.name)),
      name: person.name,
    })),
  } satisfies VoterListToSet;
}
