import { validateVote, type VoteProblem, type VoteState } from '@qando/domain';
import { hashCapabilityToken } from '../../capability-token.js';
import { changeManagedEvent, unlessOpen, type NotOpen } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export interface OrganizerVote {
  readonly votes: Readonly<Record<string, VoteState>>;
  /** Of a vote the organizer had cast through the participation link. */
  readonly heldToken?: string | undefined;
}

export type OrganizerVoteCast =
  | ManagedEventReading
  | NotOpen
  | { readonly status: 'options-changed' }
  | { readonly status: 'vote-refused'; readonly problems: readonly VoteProblem[] };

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
      const notOpen = unlessOpen(event, now);
      if (notOpen) return notOpen;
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
