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

export type PeopleProblem =
  | { readonly code: 'NO_PEOPLE' }
  | { readonly code: 'TOO_MANY_PEOPLE' }
  | (VoterNameProblem & { readonly index: number });

export type VoterListProblem =
  { readonly code: 'LIST_NAME_MISSING' } | { readonly code: 'LIST_NAME_TOO_LONG' } | PeopleProblem;

export interface VoterListValidation {
  /**
   * With its names trimmed and each person once (`sameVoterName`), as first written, also while
   * there are problems.
   */
  readonly list: VoterListInput;
  /** `index` is a person's place in the people sent, not in `list`. */
  readonly problems: readonly VoterListProblem[];
}

export function validateVoterList({ name, people }: VoterListInput): VoterListValidation {
  const newcomers = newcomersTo([], people);
  return {
    list: { name: name.trim(), people: newcomers.people },
    problems: [...listNameProblems(name), ...newcomers.problems],
  };
}

export interface Newcomers {
  /** Whoever is not listed yet (`sameVoterName`), as in `VoterListValidation`. */
  readonly people: readonly ListedPerson[];
  /** Of the names sent, and of how many the list would have with the newcomers in it. */
  readonly problems: readonly PeopleProblem[];
}

export function newcomersTo(
  listed: readonly ListedPerson[],
  sent: readonly ListedPerson[],
): Newcomers {
  // By key, not with `sameVoterName` one by one: a request can bring thousands of names.
  const there = new Set(listed.map(({ name }) => comparableName(name)));
  const people: ListedPerson[] = [];
  for (const { name } of sent) {
    const key = comparableName(name);
    if (there.has(key)) continue;
    there.add(key);
    people.push({ name: name.trim() });
  }
  return {
    people,
    problems: [
      ...countProblems(there.size),
      ...sent.flatMap(({ name }, index): PeopleProblem[] => {
        const problem = voterNameProblem(name);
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

function countProblems(people: number): PeopleProblem[] {
  if (people === 0) return [{ code: 'NO_PEOPLE' }];
  return people > MAX_LIST_PEOPLE ? [{ code: 'TOO_MANY_PEOPLE' }] : [];
}
