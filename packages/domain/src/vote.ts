import { countCharacters } from './characters.js';
import type { VoterIdentity } from './voter-identity.js';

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
  | { readonly code: 'NAME_TOO_SHORT' }
  | { readonly code: 'NAME_TOO_LONG' }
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

export const VOTER_NAME_MIN_LENGTH = 2;
export const VOTER_NAME_MAX_LENGTH = 30;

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

/** Whether a named event accepts this name, measured once trimmed. */
export function isValidVoterName(name: string): boolean {
  return nameProblems(name.trim(), name).length === 0;
}

/**
 * Whether a typed name is the voter of a stored vote, whatever the case and the spaces. A name
 * alone never identifies a voter: the caller holds the vote's token already, or acts only when
 * one vote of the event matches (a request to delete a vote, run by hand).
 */
export function sameVoterName(stored: string, typed: string): boolean {
  return comparable(stored) === comparable(typed);
}

function comparable(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** `name` is the trimmed name, or `null` on an anonymous event, where `sent` must be absent. */
function nameProblems(name: string | null, sent: string | undefined): VoteProblem[] {
  if (name === null) return sent === undefined ? [] : [{ code: 'NAME_NOT_ALLOWED' }];
  const length = countCharacters(name);
  if (length < VOTER_NAME_MIN_LENGTH) return [{ code: 'NAME_TOO_SHORT' }];
  if (length > VOTER_NAME_MAX_LENGTH) return [{ code: 'NAME_TOO_LONG' }];
  return [];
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
