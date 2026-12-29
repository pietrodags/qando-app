import {
  currentState,
  localDate,
  validateOptions,
  type OptionProblem,
  type ProposedOption,
} from '@qando/domain';
import { changeManagedEvent } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';

export interface OptionsReplacement {
  readonly options: readonly ProposedOption[];
  readonly replacesOptionIds: readonly string[];
  readonly deletesVote?: true | undefined;
}

export type OptionsChange =
  | ManagedEventReading
  | { readonly status: 'already-confirmed' }
  | { readonly status: 'voting-closed' }
  | { readonly status: 'votes-exist' }
  | { readonly status: 'options-changed' }
  | { readonly status: 'options-refused'; readonly problems: readonly OptionProblem[] };

/**
 * A save from an outdated list (another tab saved first) never undoes the other: the options it
 * started from must be the event's.
 */
export async function replaceOptions(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  { options, replacesOptionIds, deletesVote }: OptionsReplacement,
  now: () => Date,
): Promise<OptionsChange> {
  return changeManagedEvent(
    managedEvents,
    participationId,
    credentials,
    now,
    async (event, change, organizer) => {
      // Read the clock only now: the request may have waited for the lock.
      const at = now();
      const state = currentState(event, at);
      if (state === 'confirmed') return { status: 'already-confirmed' } as const;
      if (state === 'closed') return { status: 'voting-closed' } as const;
      if (event.othersVoted || (event.organizerVoted && !deletesVote)) {
        return { status: 'votes-exist' } as const;
      }
      if (!sameOptions(event.optionIds, replacesOptionIds)) {
        return { status: 'options-changed' } as const;
      }
      const checked = validateOptions(options, localDate(at, event.timeZone));
      if (!checked.ok) return { status: 'options-refused', problems: checked.problems } as const;
      await change.replaceOptions(organizer, checked.options);
      return undefined;
    },
  );
}

function sameOptions(current: readonly string[], sent: readonly string[]): boolean {
  const sorted = sent.toSorted();
  const stored = current.toSorted();
  return sorted.length === stored.length && sorted.every((id, index) => id === stored[index]);
}
