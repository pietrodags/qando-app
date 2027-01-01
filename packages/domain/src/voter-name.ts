import { countCharacters } from './characters.js';

export const VOTER_NAME_MIN_LENGTH = 2;
export const VOTER_NAME_MAX_LENGTH = 30;

export interface VoterNameProblem {
  readonly code: 'NAME_TOO_SHORT' | 'NAME_TOO_LONG';
}

export function voterNameProblem(name: string): VoterNameProblem | undefined {
  const length = countCharacters(name.trim());
  if (length < VOTER_NAME_MIN_LENGTH) return { code: 'NAME_TOO_SHORT' };
  if (length > VOTER_NAME_MAX_LENGTH) return { code: 'NAME_TOO_LONG' };
  return undefined;
}

/** Whether a named event accepts this name, measured once trimmed. */
export function isValidVoterName(name: string): boolean {
  return voterNameProblem(name) === undefined;
}

/**
 * Whether a typed name is the voter of a stored vote, whatever the case and the spaces. A name
 * alone never identifies a voter: the caller holds the vote's token already, or acts only when
 * one vote of the event matches (a request to delete a vote, run by hand).
 */
export function sameVoterName(stored: string, typed: string): boolean {
  return comparableName(stored) === comparableName(typed);
}

export function comparableName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}
