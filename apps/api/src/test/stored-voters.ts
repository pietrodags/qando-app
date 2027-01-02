import type { Database } from '../db/database.js';
import { type SeededVoter, seedVoters } from '../seed/seed-event.js';
import { testVoterTokens } from './test-dependencies.js';

export interface StoredVoter extends SeededVoter {
  /** Of their own link, for an app made with `testVoterTokens`. */
  readonly token: string;
}

/** `seedVoters`, with the token of each person's own link. */
export async function storeVoters(
  db: Pick<Database, 'update' | 'insert'>,
  eventId: string,
  names: readonly string[],
  voterListId?: string,
): Promise<StoredVoter[]> {
  const people = await seedVoters(db, eventId, names, voterListId);
  return people.map((person) => ({ ...person, token: testVoterTokens.of(person.id) }));
}
