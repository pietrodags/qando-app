import { eq, inArray, or } from 'drizzle-orm';
import { accounts, cancelledEvents, events, users } from '../../db/schema.js';
import { readdressUnsent } from '../../email/outbox.js';
import { endAccess } from './delete-account.js';
import type { Queries } from './whole-requests.js';

/**
 * Makes `email`, which the caller knows to be the person's today, the account's and the one its
 * events' emails go to. Another account that has it is joined to this one: its events pass to it.
 * The sessions and connections of both end, as somebody else may have entered with the email the
 * account leaves.
 *
 * Nothing changes when more than one Google account signs in to the two: one of them may be of
 * somebody else, who had the email before or has the one the account leaves.
 */
export async function moveAccountTo(
  queries: Queries,
  accountId: string,
  email: string,
): Promise<void> {
  await queries.transaction(async (tx) => {
    // Held first, as by whoever creates an event for them, and in one order, as two moves at once
    // may hold the same two.
    const held = await tx
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.id, accountId), eq(users.email, email)))
      .orderBy(users.id)
      .for('update');
    const ids = held.map(({ id }) => id);
    if (!ids.includes(accountId)) return;
    if ((await tx.$count(accounts, inArray(accounts.userId, ids))) > 1) return;

    const moved = await tx
      .update(events)
      .set({ ownerId: accountId, organizerEmail: email })
      .where(inArray(events.ownerId, ids))
      .returning({ id: events.id });
    await readdressUnsent(
      tx,
      moved.map(({ id }) => id),
      email,
    );
    const other = ids.find((id) => id !== accountId);
    if (other !== undefined) {
      // After the events: a cancellation their change waited for has written its tombstone.
      await tx
        .update(cancelledEvents)
        .set({ ownerId: accountId })
        .where(eq(cancelledEvents.ownerId, other));
    }
    for (const id of ids) await endAccess(tx, id);
    if (other !== undefined) await tx.delete(users).where(eq(users.id, other));
    await tx.update(users).set({ email }).where(eq(users.id, accountId));
  });
}
