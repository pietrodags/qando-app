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

export interface VoterListValidation {
  /**
   * With its names trimmed and each person once (`sameVoterName`), as first written; while there
   * are problems too, for a page to count the people.
   */
  readonly list: VoterListInput;
  /** None when the list can be kept. `index` is a person's place in the people sent. */
  readonly problems: readonly VoterListProblem[];
}

export function validateVoterList({ name, people }: VoterListInput): VoterListValidation {
  // By key, not with `sameVoterName` one by one: a request can bring thousands of names.
  const listed = new Map<string, ListedPerson>();
  for (const person of people) {
    const key = comparableName(person.name);
    if (!listed.has(key)) listed.set(key, { name: person.name.trim() });
  }
  return {
    list: { name: name.trim(), people: [...listed.values()] },
    problems: [
      ...listNameProblems(name),
      ...countProblems(listed.size),
      ...people.flatMap((person, index): VoterListProblem[] => {
        const problem = voterNameProblem(person.name);
        return problem ? [{ ...problem, index }] : [];
      }),
    ],
  };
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
