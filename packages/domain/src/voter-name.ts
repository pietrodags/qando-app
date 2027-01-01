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

export function isValidVoterName(name: string): boolean {
  return voterNameProblem(name) === undefined;
}

/**
 * Whether two names are the same, whatever the case and the spaces. It does not tell whose a
 * stored vote is, as two people may write one name in an event: that takes the vote's token, or
 * that no other vote has the name.
 */
export function sameVoterName(stored: string, typed: string): boolean {
  return comparableName(stored) === comparableName(typed);
}

export function comparableName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

const alphabetical = new Intl.Collator('es', { numeric: true });

/** The order every page shows names in. */
export function compareNames(a: string, b: string): number {
  return alphabetical.compare(a, b);
}
