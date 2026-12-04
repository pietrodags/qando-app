import { countCharacters } from './characters.js';

export const ORGANIZER_NAME_MIN_LENGTH = 2;
export const ORGANIZER_NAME_MAX_LENGTH = 30;
export const EVENT_TITLE_MAX_LENGTH = 50;

export interface EventDetails {
  readonly organizerName: string;
  readonly title: string;
}

export type DetailsProblem =
  | { readonly code: 'NAME_MISSING' }
  | { readonly code: 'NAME_TOO_SHORT' }
  | { readonly code: 'NAME_TOO_LONG' }
  | { readonly code: 'TITLE_MISSING' }
  | { readonly code: 'TITLE_TOO_LONG' };

/** The name's problem first. Each is measured once trimmed, in characters as people see them. */
export function detailsProblems(details: EventDetails): readonly DetailsProblem[] {
  return [organizerNameProblem(details.organizerName), titleProblem(details.title)].filter(
    (problem) => problem !== undefined,
  );
}

/** Also the rule of the name a new account takes from the wizard. */
export function organizerNameProblem(
  organizerName: string,
): Extract<DetailsProblem, { code: `NAME_${string}` }> | undefined {
  const name = countCharacters(organizerName.trim());
  if (name === 0) return { code: 'NAME_MISSING' };
  if (name < ORGANIZER_NAME_MIN_LENGTH) return { code: 'NAME_TOO_SHORT' };
  if (name > ORGANIZER_NAME_MAX_LENGTH) return { code: 'NAME_TOO_LONG' };
  return undefined;
}

/** Also the rule of the wizard's first step, which asks the title alone. */
export function titleProblem(
  title: string,
): Extract<DetailsProblem, { code: `TITLE_${string}` }> | undefined {
  const length = countCharacters(title.trim());
  if (length === 0) return { code: 'TITLE_MISSING' };
  if (length > EVENT_TITLE_MAX_LENGTH) return { code: 'TITLE_TOO_LONG' };
  return undefined;
}
