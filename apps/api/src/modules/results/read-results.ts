import type { Option, PublicEvent, VoterIdentity } from '@qando/contracts/public-events';
import type { Results, ResultsOption } from '@qando/contracts/results';
import {
  compareNames,
  currentState,
  resultsOf,
  type OptionTally,
  type StoredEventState,
  type VoteState,
} from '@qando/domain';
import {
  actingOrganizer,
  refusalSinceTheCheck,
  type ActingOrganizer,
  type ManagedEvents,
  type ManagementRefusal,
} from '../management/managed-events.js';

/** A state per option ID; `name` is null on anonymous events. */
export interface StoredVote {
  readonly name: string | null;
  readonly votes: Readonly<Record<string, VoteState>>;
}

export type StoredResultsEvent = {
  readonly title: string;
  readonly timeZone: string;
  readonly voterIdentity: VoterIdentity;
  readonly options: readonly Option[];
  readonly confirmedOption: Option | null;
  /** In the order they were cast, so voters with the same name are told apart the same way. */
  readonly votes: readonly StoredVote[];
} & StoredEventState;

export type ResultsLookup =
  | { readonly status: 'found'; readonly event: StoredResultsEvent }
  | { readonly status: 'cancelled'; readonly title: string }
  | { readonly status: 'participation-link' }
  | { readonly status: 'missing' };

export type StoredOrganizerEvent = StoredResultsEvent & {
  readonly organizerName: string;
  readonly note: string | null;
  readonly deadline: string;
  readonly organizerVote: Readonly<Record<string, VoteState>> | null;
};

/** Port to the stored events, by their results link or for the organizer who manages one. */
export interface EventResults {
  find(resultsId: string): Promise<ResultsLookup>;
  /** Undefined if it was deleted since the access check. */
  ofOrganizer(organizer: ActingOrganizer): Promise<StoredOrganizerEvent | undefined>;
}

export type ResultsReading =
  | { readonly status: 'found'; readonly results: Results }
  | Exclude<ResultsLookup, { readonly status: 'found' }>;

export async function readResults(
  eventResults: EventResults,
  resultsId: string,
  now: () => Date,
): Promise<ResultsReading> {
  const lookup = await eventResults.find(resultsId);
  return lookup.status === 'found'
    ? { status: 'found', results: resultsOfEvent(lookup.event, now()) }
    : lookup;
}

/**
 * The event as its voting page shows it, but for whether it has a list of who votes, which is not
 * read: without it, a `PublicEvent` says that anybody with the link votes.
 */
export type OrganizerEvent = Omit<PublicEvent, 'hasVoterList'>;

export type OrganizerEventReading =
  | {
      readonly status: 'found';
      readonly event: OrganizerEvent;
      readonly organizerVote: Readonly<Record<string, VoteState>> | null;
      readonly results: Results;
    }
  | ManagementRefusal;

/** The event, its organizer's vote and its results, from one read. */
export async function readOrganizerEvent(
  managedEvents: ManagedEvents,
  eventResults: EventResults,
  participationId: string,
  accountId: string,
  now: () => Date,
): Promise<OrganizerEventReading> {
  const access = await actingOrganizer(managedEvents, participationId, { accountId });
  if (access.status !== 'granted') return access;
  const stored = await eventResults.ofOrganizer(access.organizer);
  if (!stored) return refusalSinceTheCheck(managedEvents, participationId, { accountId });
  const at = now();
  const { title, organizerName, note, deadline, timeZone, options, confirmedOption } = stored;
  return {
    status: 'found',
    event: {
      title,
      organizerName,
      note,
      deadline,
      timeZone,
      voterIdentity: stored.voterIdentity,
      state: currentState(stored, at),
      options: [...options],
      confirmedOption,
    },
    organizerVote: stored.organizerVote,
    results: resultsOfEvent(stored, at),
  };
}

function resultsOfEvent(event: StoredResultsEvent, at: Date): Results {
  const results = resultsOf(
    event.options.map(({ id }) => id),
    event.votes.map(({ votes }) => votes),
  );
  const labels = event.voterIdentity === 'anonymous' ? null : nameLabels(event.votes);
  const optionsById = new Map(event.options.map((option) => [option.id, option]));
  const optionOf = (optionId: string): Option => {
    const option = optionsById.get(optionId);
    if (!option) throw new Error('A tally of an option the event does not have');
    return option;
  };

  const shown = ({ optionId, preferred, available, unavailable }: OptionTally): ResultsOption => ({
    option: optionOf(optionId),
    preferred,
    available,
    unavailable,
    ...(labels ? { names: namesOf(optionId, event.votes, labels) } : {}),
  });

  return {
    title: event.title,
    timeZone: event.timeZone,
    final: currentState(event, at) !== 'open',
    outcome: results.outcome,
    voters: results.voters,
    attending: results.attending,
    notAttending: results.notAttending,
    winnersListed: results.winnersListed,
    winners: results.winners.map(shown),
    alternatives: results.alternatives.map(shown),
    confirmedOption: event.confirmedOption,
  };
}

function namesOf(
  optionId: string,
  votes: readonly StoredVote[],
  labels: readonly (string | null)[],
): Record<VoteState, string[]> {
  const names: Record<VoteState, string[]> = { preferred: [], available: [], unavailable: [] };
  votes.forEach(({ votes: states }, at) => {
    const label = labels[at];
    if (label) names[states[optionId] ?? 'unavailable'].push(label);
  });
  for (const list of Object.values(names)) list.sort(compareNames);
  return names;
}

/**
 * A name taken by an earlier vote gets the first number that is nobody's name or label: two
 * voters called Ana are "Ana" and "Ana (2)" on every option, and a voter really called "Ana (2)"
 * keeps it.
 */
function nameLabels(votes: readonly StoredVote[]): (string | null)[] {
  const names = new Set(votes.map(({ name }) => name));
  const taken = new Set<string>();
  const free = (label: string) => !names.has(label) && !taken.has(label);
  return votes.map(({ name }) => {
    if (name === null) return null;
    let label = name;
    for (let number = 2; taken.has(label); number += 1) {
      const numbered = `${name} (${number})`;
      if (free(numbered)) label = numbered;
    }
    taken.add(label);
    return label;
  });
}
