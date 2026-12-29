import { currentState, validateVote, type VoteProblem, type VoteState } from '@qando/domain';
import { hashCapabilityToken } from '../../capability-token.js';
import { changeManagedEvent } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export interface OrganizerVote {
  readonly votes: Readonly<Record<string, VoteState>>;
  /** Of a vote the organizer had cast through the participation link. */
  readonly heldToken?: string | undefined;
}

export type OrganizerVoteCast =
  | ManagedEventReading
  | { readonly status: 'already-confirmed' }
  | { readonly status: 'voting-closed' }
  | { readonly status: 'options-changed' }
  | { readonly status: 'vote-refused'; readonly problems: readonly VoteProblem[] };

/** The same vote whatever it is sent from: sent again, it replaces the one before. */
export async function castOrganizerVote(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  { votes, heldToken }: OrganizerVote,
  now: () => Date,
): Promise<OrganizerVoteCast> {
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      // Read the clock only now: the request may have waited for the lock.
      const state = currentState(event, now());
      if (state === 'confirmed') return { status: 'already-confirmed' } as const;
      if (state === 'closed') return { status: 'voting-closed' } as const;
      const named = event.voterIdentity !== 'anonymous';
      const checked = validateVote(event, { ...(named && { name: event.organizerName }), votes });
      if (checked.status === 'other-options') return { status: 'options-changed' } as const;
      if (checked.status === 'invalid') {
        return { status: 'vote-refused', problems: checked.problems } as const;
      }
      const held = heldToken === undefined ? undefined : hashCapabilityToken(heldToken);
      await change.vote(organizer, checked.vote, held);
      return undefined;
    },
  );
}
