import { and, eq, inArray, isNotNull, lt, notExists, sql } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import {
  cancelledEvents,
  events,
  oauthAccessTokens,
  oauthClientAssertions,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  sessions,
  users,
  verifications,
} from '../../db/schema.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * How long an application nobody is connected to is kept after the last request that named it
 * or the last read of its document. A request dates the application before Better Auth reads it
 * (`createAuth`), and the consent page must be answered within 10 minutes of the request to
 * connect: one being used is never a day old.
 */
const applicationKeptFor = 24 * 60 * 60 * 1000;

/**
 * Deletes what the sign-in no longer keeps, in the caller's transaction (the scheduled
 * deletion's, `apps/api/src/retention`). An account's sessions, consents and tokens go with it
 * by the cascade of their keys; an expired code goes as it holds the email it was asked for.
 * Answers how many accounts it deleted.
 */
export async function deleteNoLongerKept(
  queries: Database | Transaction,
  now: Date,
): Promise<number> {
  const unused = and(
    // 6 months by the calendar in UTC, whatever the database's time zone.
    lt(
      users.lastSeenAt,
      sql`(${now}::timestamptz at time zone 'UTC' - interval '6 months') at time zone 'UTC'`,
    ),
    notExists(
      queries.select({ owner: events.ownerId }).from(events).where(eq(events.ownerId, users.id)),
    ),
  );
  // One being signed in to is left for the next run: whoever holds it may be waiting for its
  // events, which this transaction holds.
  const held = await queries
    .select({ id: users.id })
    .from(users)
    .where(unused)
    .for('update', { skipLocked: true });
  // Checked again by a new statement, which sees what was committed before they were held.
  const deleted = await queries
    .delete(users)
    .where(
      and(
        inArray(
          users.id,
          held.map(({ id }) => id),
        ),
        unused,
      ),
    )
    .returning({ id: users.id });
  // An account with no event left has no cancellation under way, so no tombstone comes after.
  await queries.delete(cancelledEvents).where(
    inArray(
      cancelledEvents.ownerId,
      deleted.map(({ id }) => id),
    ),
  );
  // The sessions before the codes, as the exchange of a code holds the session it was given in
  // before it uses the code up (`onlyWhileConnected`).
  await queries.delete(sessions).where(lt(sessions.expiresAt, now));
  await queries.delete(verifications).where(lt(verifications.expiresAt, now));
  await deleteUsedUpAccess(queries, now);
  return deleted.length;
}

/**
 * Deletes what applications were given and Better Auth can no longer take, so that it answers
 * every request as it would with the rows still stored:
 * - the refresh tokens past their expiry, replaced or not, with the access tokens issued with
 *   them: Better Auth refuses an expired one before anything else it checks. Until then a
 *   replaced one stays, as presenting it again takes back every token the application holds for
 *   the account, and a deleted one would only be refused;
 * - the access tokens stored past their expiry: none is since every request to connect or for
 *   tokens asks for the connector (`createAuth`), and one stored before goes once expired;
 * - the applications read from their document that no account allowed, that hold no token (once
 *   the tokens above are gone, so in the same run) and that no request named for a day: Better
 *   Auth reads the document again for one it does not find, so connecting it again stores it;
 * - the proofs of signed requests past their expiry, by when the statement they recorded is
 *   refused as expired. The proofs that a token is bound to a key are sign-in codes' rows
 *   (`verifications`), deleted with the codes.
 */
async function deleteUsedUpAccess(queries: Database | Transaction, now: Date): Promise<void> {
  await queries.delete(oauthRefreshTokens).where(lt(oauthRefreshTokens.expiresAt, now));
  await queries.delete(oauthAccessTokens).where(lt(oauthAccessTokens.expiresAt, now));
  await queries
    .delete(oauthClients)
    .where(
      and(
        isNotNull(oauthClients.clientDiscoveryId),
        lt(oauthClients.updatedAt, new Date(now.getTime() - applicationKeptFor)),
        notExists(
          queries
            .select({ id: oauthConsents.id })
            .from(oauthConsents)
            .where(eq(oauthConsents.clientId, oauthClients.clientId)),
        ),
        notExists(
          queries
            .select({ id: oauthRefreshTokens.id })
            .from(oauthRefreshTokens)
            .where(eq(oauthRefreshTokens.clientId, oauthClients.clientId)),
        ),
        notExists(
          queries
            .select({ id: oauthAccessTokens.id })
            .from(oauthAccessTokens)
            .where(eq(oauthAccessTokens.clientId, oauthClients.clientId)),
        ),
      ),
    );
  await queries.delete(oauthClientAssertions).where(lt(oauthClientAssertions.expiresAt, now));
}
