import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { accounts, cancelledEvents, events, notifications, users } from '../../db/schema.js';
import { deleteWithItsAccess } from './delete-account.js';
import type { Queries } from './whole-requests.js';

/**
 * Makes `email`, which the caller knows to be the person's today, the account's and the one its
 * events' emails go to. Another account that has it is joined to this one: its events pass to it,
 * and its sessions and connections end. Unless a Google account signs in to that other one too: it
 * may be of somebody who had the email before, and nothing changes.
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
    const other = ids.find((id) => id !== accountId);
    if (other !== undefined && (await tx.$count(accounts, eq(accounts.userId, other))) > 0) return;

    const moved = await tx
      .update(events)
      .set({ ownerId: accountId, organizerEmail: email })
      .where(inArray(events.ownerId, ids))
      .returning({ id: events.id });
    await tx
      .update(notifications)
      .set({ recipient: email })
      .where(
        and(
          inArray(
            notifications.eventId,
            moved.map(({ id }) => id),
          ),
          ne(notifications.status, 'sent'),
        ),
      );
    if (other !== undefined) {
      // After the events: a cancellation their change waited for has written its tombstone.
      await tx
        .update(cancelledEvents)
        .set({ ownerId: accountId })
        .where(eq(cancelledEvents.ownerId, other));
      await deleteWithItsAccess(tx, other);
    }
    await tx.update(users).set({ email }).where(eq(users.id, accountId));
  });
}
