import { eq, inArray } from 'drizzle-orm';
import { cancelledEvents, events, sessions, users, verifications } from '../../db/schema.js';
import { withdrawConnections } from './account-connections.js';
import type { Queries } from './whole-requests.js';

/**
 * Deletes, in one transaction (part of the one `queries` is in, if any), the account with
 * everything it owns, and the stored code under `codeIdentifier`, used up. What is not deleted by
 * name goes by the cascade of its key to the account. Answers how many of its events it deleted.
 */
export async function deleteAccount(
  queries: Queries,
  accountId: string,
  codeIdentifier: string,
): Promise<number> {
  return queries.transaction(async (tx) => {
    // The account is held first: an event being created for it waits, then finds no account to
    // own it, so no event is left behind, and none can stop the account's deletion.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, accountId)).for('update');
    const deleted = await tx
      .delete(events)
      .where(eq(events.ownerId, accountId))
      .returning({ id: events.id });
    // After the events: a cancellation the deletion waited for has written its tombstone.
    await tx.delete(cancelledEvents).where(eq(cancelledEvents.ownerId, accountId));
    await deleteWithTheirAccess(tx, [accountId]);
    await tx.delete(verifications).where(eq(verifications.identifier, codeIdentifier));
    return deleted.length;
  });
}

/**
 * Deletes the accounts, their sessions and what they allowed applications to do. The caller's
 * transaction holds their rows, and leaves them no event: the key of one stops the deletion.
 *
 * Their sessions are held first and their connections withdrawn by name, the refresh tokens last:
 * a sign-out deletes a session and then sets the refresh tokens that name it to none, and a
 * disconnection deletes a consent and then its refresh tokens (`withdrawConnections`), so neither
 * of the two at once waits for the deletion while the deletion waits for it. Left to the keys'
 * cascade, the order would be the one PostgreSQL follows them in, by the names it gave them, which
 * a key declared again changes.
 */
export async function deleteWithTheirAccess(
  tx: Queries,
  accountIds: readonly string[],
): Promise<void> {
  await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(inArray(sessions.userId, [...accountIds]))
    .for('update');
  for (const accountId of accountIds) await withdrawConnections(tx, accountId);
  await tx.delete(users).where(inArray(users.id, [...accountIds]));
}
