import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { events, eventVoters } from '../db/schema.js';
import { testVoterTokens } from './test-dependencies.js';

export interface StoredVoter {
  readonly id: string;
  readonly name: string;
  /** Of their own link, for an app made with `testVoterTokens`. */
  readonly token: string;
}

/** Gives the event a list of who votes, and answers its people in the order of `names`. */
export async function storeVoters(
  db: Pick<Database, 'update' | 'insert'>,
  eventId: string,
  names: readonly string[],
  voterListId: string = randomUUID(),
): Promise<StoredVoter[]> {
  await db
    .update(events)
    .set({ voterListId, voterListName: 'Familia' })
    .where(eq(events.id, eventId));
  const people = names.map((name) => ({ id: randomUUID(), name }));
  if (people.length > 0) {
    await db.insert(eventVoters).values(people.map((person) => ({ ...person, eventId })));
  }
  return people.map((person) => ({ ...person, token: testVoterTokens.of(person.id) }));
}
