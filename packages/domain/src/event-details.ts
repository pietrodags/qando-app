import { countCharacters } from './characters.js';

export const ORGANIZER_NAME_MIN_LENGTH = 2;
export const ORGANIZER_NAME_MAX_LENGTH = 30;
export const EVENT_TITLE_MAX_LENGTH = 50;

export interface OrganizerNameProblem {
  readonly code: 'NAME_MISSING' | 'NAME_TOO_SHORT' | 'NAME_TOO_LONG';
}

export interface TitleProblem {
  readonly code: 'TITLE_MISSING' | 'TITLE_TOO_LONG';
}

/** Measured once trimmed, in characters as people see them, as the title is. */
export function organizerNameProblem(organizerName: string): OrganizerNameProblem | undefined {
  const name = countCharacters(organizerName.trim());
  if (name === 0) return { code: 'NAME_MISSING' };
  if (name < ORGANIZER_NAME_MIN_LENGTH) return { code: 'NAME_TOO_SHORT' };
  if (name > ORGANIZER_NAME_MAX_LENGTH) return { code: 'NAME_TOO_LONG' };
  return undefined;
}

export function titleProblem(title: string): TitleProblem | undefined {
  const length = countCharacters(title.trim());
  if (length === 0) return { code: 'TITLE_MISSING' };
  if (length > EVENT_TITLE_MAX_LENGTH) return { code: 'TITLE_TOO_LONG' };
  return undefined;
}
