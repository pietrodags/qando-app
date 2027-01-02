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
 * Whether two names are the same but for the case and extra spaces. Two people may share one in an
 * event: to tell whose a vote is, check its token too, or that no other vote has the name.
 */
export function sameVoterName(stored: string, typed: string): boolean {
  return comparableName(stored) === comparableName(typed);
}

/** The same for two names that `sameVoterName` takes as one, to look up one among many. */
export function comparableName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

const byValue = new Intl.Collator('es', { numeric: true });
const asWritten = new Intl.Collator('es');

/** The order every page shows names in. */
export function compareNames(a: string, b: string): number {
  return byValue.compare(comparableName(a), comparableName(b)) || asWritten.compare(a, b);
}
