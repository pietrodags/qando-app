import { eq } from 'drizzle-orm';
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
    await endAccess(tx, accountId);
    await tx.delete(users).where(eq(users.id, accountId));
    await tx.delete(verifications).where(eq(verifications.identifier, codeIdentifier));
    return deleted.length;
  });
}

/**
 * Ends the account's sessions and withdraws what it allowed applications to do, in the caller's
 * transaction, which holds the account's row.
 *
 * Its sessions are held first and its connections withdrawn by name, the refresh tokens last: a
 * sign-out deletes a session and then sets the refresh tokens that name it to none, and a
 * disconnection deletes a consent and then its refresh tokens (`withdrawConnections`), so neither
 * of the two at once waits for this while this waits for it. The sessions deleted before the
 * consents, or either left to the cascade of an account's deletion, would take the refresh tokens
 * sooner.
 */
export async function endAccess(tx: Queries, accountId: string): Promise<void> {
  await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.userId, accountId))
    .for('update');
  await withdrawConnections(tx, accountId);
  await tx.delete(sessions).where(eq(sessions.userId, accountId));
}
