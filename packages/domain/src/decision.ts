import { currentState, type EventState, type StoredEventState } from './event-state.js';
import { resultsOf } from './results.js';
import type { VoteState } from './vote.js';

/** What the question before confirming a date is asked from. */
export interface DecisionFacts {
  readonly state: EventState;
  readonly voters: number;
  readonly recommendedOptionIds: readonly string[];
}

export function decisionFacts(
  optionIds: readonly string[],
  votes: readonly Readonly<Record<string, VoteState>>[],
  stored: StoredEventState,
  at: Date,
): DecisionFacts {
  const { voters, winners } = resultsOf(optionIds, votes);
  return {
    state: currentState(stored, at),
    voters,
    recommendedOptionIds: winners.map(({ optionId }) => optionId),
  };
}

/**
 * The facts written as one text, the same for the same facts whatever the order of their keys
 * and whatever else the object carries: what tells whether a decision is still asked from the
 * facts it was agreed to from.
 */
export function factsWritten(facts: DecisionFacts): string {
  const { state, voters, recommendedOptionIds } = facts;
  // A fact added to `DecisionFacts` does not compile here until it is written too, so neither
  // what a confirmation code signs nor the check with the event locked can leave it out.
  return JSON.stringify({ state, voters, recommendedOptionIds } satisfies Record<
    keyof DecisionFacts,
    unknown
  >);
}

/**
 * What makes confirming a date unusual, said by the question before it. `open`: voting is still
 * open, and confirming closes it.
 */
export type ConfirmationNote =
  'no-votes' | 'nobody-can-attend' | 'not-recommended' | 'open' | 'open-no-votes';

/**
 * In the order the question says them. None is the usual case (voting closed, a recommended date,
 * votes in), confirmed without a question.
 */
export function confirmationNotes(facts: DecisionFacts, optionId: string): ConfirmationNote[] {
  const { state, voters, recommendedOptionIds } = facts;
  const notes: ConfirmationNote[] = [];
  if (voters === 0) notes.push('no-votes');
  else if (recommendedOptionIds.length === 0) notes.push('nobody-can-attend');
  else if (!recommendedOptionIds.includes(optionId)) notes.push('not-recommended');
  if (state === 'open') notes.push(voters === 0 ? 'open-no-votes' : 'open');
  return notes;
}
