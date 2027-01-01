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

/** Gives the event a list of who votes, in the order of `names`. */
export async function storeVoters(
  db: Pick<Database, 'update' | 'insert'>,
  eventId: string,
  names: readonly string[],
): Promise<StoredVoter[]> {
  await db.update(events).set({ voterListName: 'Familia' }).where(eq(events.id, eventId));
  const stored = await db
    .insert(eventVoters)
    .values(names.map((name) => ({ eventId, name })))
    .returning({ id: eventVoters.id, name: eventVoters.name });
  return stored.map((voter) => ({ ...voter, token: testVoterTokens.of(voter.id) }));
}
