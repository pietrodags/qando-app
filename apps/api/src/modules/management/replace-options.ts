import { localDate, validateOptions, type OptionProblem, type ProposedOption } from '@qando/domain';
import { changeManagedEvent, unlessOpen, type NotOpen } from './change-managed-event.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import type { ManagedEventReading } from './read-managed-event.js';
import { sameMembers } from './same-members.js';

export interface OptionsReplacement {
  readonly options: readonly ProposedOption[];
  readonly replacesOptionIds: readonly string[];
  readonly deletesVote?: true | undefined;
}

export type OptionsChange =
  | ManagedEventReading
  | NotOpen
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
      const notOpen = unlessOpen(event, now);
      if (notOpen) return notOpen;
      if (event.othersVoted || (event.organizerVoted && !deletesVote)) {
        return { status: 'votes-exist' } as const;
      }
      if (!sameMembers(event.optionIds, replacesOptionIds)) {
        return { status: 'options-changed' } as const;
      }
      const checked = validateOptions(options, localDate(now(), event.timeZone));
      if (!checked.ok) return { status: 'options-refused', problems: checked.problems } as const;
      await change.replaceOptions(organizer, checked.options);
      return undefined;
    },
  );
}
