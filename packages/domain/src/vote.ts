import type { VoterIdentity } from './voter-identity.js';
import { voterNameProblem, type VoterNameProblem } from './voter-name.js';

export type VoteState = 'available' | 'preferred' | 'unavailable';

export interface VotingEvent {
  readonly voterIdentity: VoterIdentity;
  readonly optionIds: readonly string[];
}

export interface VoteInput {
  readonly name?: string | undefined;
  readonly votes: Readonly<Record<string, VoteState>>;
}

export interface ValidVote {
  /** Trimmed; `null` on an anonymous event. */
  readonly name: string | null;
  readonly votes: Readonly<Record<string, VoteState>>;
}

export type VoteProblem =
  | VoterNameProblem
  | { readonly code: 'NAME_NOT_ALLOWED' }
  | { readonly code: 'OPTION_MISSING'; readonly optionId: string }
  | { readonly code: 'SEVERAL_PREFERRED'; readonly optionIds: readonly string[] };

/**
 * `other-options`: the vote answers an option the event does not have, as when the organizer
 * replaced the options since the page loaded, so the voter has to answer them as they are now.
 */
export type VoteValidation =
  | { readonly status: 'valid'; readonly vote: ValidVote }
  | { readonly status: 'invalid'; readonly problems: readonly VoteProblem[] }
  | { readonly status: 'other-options' };

/**
 * Every problem is listed at once; `other-options` comes before any of them. An option left
 * unanswered is a problem, never a default state.
 */
export function validateVote(event: VotingEvent, input: VoteInput): VoteValidation {
  const offered = new Set(event.optionIds);
  if (Object.keys(input.votes).some((optionId) => !offered.has(optionId))) {
    return { status: 'other-options' };
  }
  const name = event.voterIdentity === 'anonymous' ? null : (input.name ?? '').trim();
  const problems = [
    ...nameProblems(name, input.name),
    ...optionProblems(event.optionIds, input.votes),
  ];
  return problems.length === 0
    ? { status: 'valid', vote: { name, votes: input.votes } }
    : { status: 'invalid', problems };
}

/** `name` is the trimmed name, or `null` on an anonymous event, where `sent` must be absent. */
function nameProblems(name: string | null, sent: string | undefined): VoteProblem[] {
  if (name === null) return sent === undefined ? [] : [{ code: 'NAME_NOT_ALLOWED' }];
  const problem = voterNameProblem(name);
  return problem ? [problem] : [];
}

function optionProblems(
  optionIds: readonly string[],
  votes: Readonly<Record<string, VoteState>>,
): VoteProblem[] {
  const problems: VoteProblem[] = optionIds
    .filter((optionId) => !Object.hasOwn(votes, optionId))
    .map((optionId) => ({ code: 'OPTION_MISSING' as const, optionId }));
  const preferred = Object.keys(votes).filter((optionId) => votes[optionId] === 'preferred');
  if (preferred.length > 1) problems.push({ code: 'SEVERAL_PREFERRED', optionIds: preferred });
  return problems;
}

export type VoteSummary = 'preferred' | 'noPreferred' | 'nonePossible';

export function summaryOf(votes: Readonly<Record<string, VoteState>>): VoteSummary {
  const states = Object.values(votes);
  if (states.includes('preferred')) return 'preferred';
  return states.includes('available') ? 'noPreferred' : 'nonePossible';
}
