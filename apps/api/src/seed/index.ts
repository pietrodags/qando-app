// What the acceptance tests and `npm run db:seed` need from the database, by its URL alone: the
// pool and Drizzle stay behind it.
import { randomUUID } from 'node:crypto';
import { count, eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { createDatabase } from '../db/database.js';
import { events, sessions, users } from '../db/schema.js';
import { voterTokens } from '../modules/participations/voter-tokens.js';
import {
  seedEvent,
  seedVoters,
  type EventSeed,
  type SeededEvent,
  type VoteSeed,
} from './seed-event.js';
import { storedRows, type StoredRows } from './stored-rows.js';
import { storedVotes } from './stored-votes.js';

export type { EventSeed, OptionSeed, Outcome, SeededEvent, VoteSeed } from './seed-event.js';
export type { StoredRows } from './stored-rows.js';

export interface Seeder {
  seed(seed: EventSeed): Promise<SeededEvent>;
  votesOf(publicId: string): Promise<VoteSeed[]>;
  rowsOf(eventId: string): Promise<StoredRows>;
  /**
   * Gives an event a list of who votes, whatever its state, and answers the token of each person's
   * own link, in the order of `names`. `authSecret` is the API's: with another, the tokens are of
   * nobody.
   */
  listVoters(eventId: string, names: readonly string[], authSecret: string): Promise<string[]>;
  /**
   * Gives the verified account of an email this name, creating the account if it has none yet,
   * as if it had already created an event: signing in with a code then opens its session.
   */
  nameAccount(email: string, name: string): Promise<void>;
  eventsOwnedBy(email: string): Promise<number>;
  accountName(email: string): Promise<string | null>;
  accountId(email: string): Promise<string | null>;
  endSessionsOf(email: string): Promise<void>;
  close(): Promise<void>;
}

export function openSeeder(url: string): Seeder {
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const db = createDatabase(pool);
  return {
    seed: (seed) => seedEvent(db, seed),
    votesOf: (publicId) => storedVotes(db, publicId),
    rowsOf: (eventId) => storedRows(db, eventId),
    listVoters: async (eventId, names, authSecret) => {
      const people = await seedVoters(db, eventId, names);
      const tokens = voterTokens(authSecret);
      return people.map(({ id }) => tokens.of(id));
    },
    nameAccount: async (email, name) => {
      // Better Auth stores emails lowercase.
      const stored = email.trim().toLowerCase();
      await db
        .insert(users)
        .values({ id: randomUUID(), name, email: stored, emailVerified: true })
        .onConflictDoUpdate({ target: users.email, set: { name } });
    },
    eventsOwnedBy: async (email) => {
      const [row] = await db
        .select({ owned: count() })
        .from(events)
        .innerJoin(users, eq(users.id, events.ownerId))
        .where(eq(users.email, email.trim().toLowerCase()));
      return row?.owned ?? 0;
    },
    accountName: async (email) => {
      const [row] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()));
      return row?.name ?? null;
    },
    accountId: async (email) => {
      const [row] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()));
      return row?.id ?? null;
    },
    endSessionsOf: async (email) => {
      const owner = db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email.trim().toLowerCase()));
      await db.delete(sessions).where(inArray(sessions.userId, owner));
    },
    close: () => pool.end(),
  };
}
