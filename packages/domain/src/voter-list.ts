import { countCharacters } from './characters.js';
import { comparableName, voterNameProblem, type VoterNameProblem } from './voter-name.js';

export const VOTER_LIST_NAME_MAX_LENGTH = 50;
export const MAX_LIST_PEOPLE = 300;
/** With this many an account adds no other; two accounts joined into one may keep more. */
export const MAX_VOTER_LISTS = 50;

export interface ListedPerson {
  readonly name: string;
}

export interface VoterListInput {
  readonly name: string;
  readonly people: readonly ListedPerson[];
}

export type VoterListProblem =
  | { readonly code: 'LIST_NAME_MISSING' }
  | { readonly code: 'LIST_NAME_TOO_LONG' }
  | { readonly code: 'NO_PEOPLE' }
  | { readonly code: 'TOO_MANY_PEOPLE' }
  | (VoterNameProblem & { readonly index: number });

export type VoterListValidation =
  | { readonly status: 'valid'; readonly list: VoterListInput }
  | { readonly status: 'invalid'; readonly problems: readonly VoterListProblem[] };

/**
 * A valid list comes with its names trimmed and each person once, as first written
 * (`sameVoterName`). Every problem is told at once; `index` is the person's place in `people`.
 */
export function validateVoterList({ name, people }: VoterListInput): VoterListValidation {
  // By key, not with `sameVoterName` one by one: a request can bring thousands of names.
  const listed = new Map<string, ListedPerson>();
  for (const person of people) {
    const key = comparableName(person.name);
    if (!listed.has(key)) listed.set(key, { name: person.name.trim() });
  }
  const problems = [
    ...listNameProblems(name),
    ...countProblems(listed.size),
    ...people.flatMap((person, index): VoterListProblem[] => {
      const problem = voterNameProblem(person.name);
      return problem ? [{ ...problem, index }] : [];
    }),
  ];
  return problems.length === 0
    ? { status: 'valid', list: { name: name.trim(), people: [...listed.values()] } }
    : { status: 'invalid', problems };
}

function listNameProblems(name: string): VoterListProblem[] {
  const length = countCharacters(name.trim());
  if (length === 0) return [{ code: 'LIST_NAME_MISSING' }];
  return length > VOTER_LIST_NAME_MAX_LENGTH ? [{ code: 'LIST_NAME_TOO_LONG' }] : [];
}

function countProblems(people: number): VoterListProblem[] {
  if (people === 0) return [{ code: 'NO_PEOPLE' }];
  return people > MAX_LIST_PEOPLE ? [{ code: 'TOO_MANY_PEOPLE' }] : [];
}

export function sortedByName<T extends { readonly name: string }>(named: readonly T[]): T[] {
  const alphabetical = new Intl.Collator('es', { numeric: true });
  return [...named].sort((a, b) => alphabetical.compare(a.name, b.name));
}
