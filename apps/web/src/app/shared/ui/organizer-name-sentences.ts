import type { OrganizerNameProblem } from '@qando/domain';

export const ORGANIZER_NAME_SENTENCES: Readonly<Record<OrganizerNameProblem['code'], string>> = {
  NAME_MISSING: 'organizerName.missing',
  NAME_TOO_SHORT: 'organizerName.tooShort',
  NAME_TOO_LONG: 'organizerName.tooLong',
};
