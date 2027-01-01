import { randomUUID } from 'node:crypto';
import { and, eq, inArray, or } from 'drizzle-orm';
import { accounts, cancelledEvents, events, users, voterLists } from '../../db/schema.js';
import { readdressUnsent } from '../../email/outbox.js';
import { deleteWithTheirAccess } from './delete-account.js';
import { moveOrganizersVote } from '../participations/organizers-vote-repository.js';
import type { FingerprintOf } from '../participations/voter-fingerprints.js';
import type { Queries } from './whole-requests.js';

/**
 * Puts a new account in the place of this one, with `email`, which the caller knows to be the
 * person's today: its Google account, its events, its vote in them, their emails and its lists of
 * who votes pass to it, and so do the events and the lists of another account that has the email,
 * whose place it takes too, and its name if this one has none.
 *
 * It is a new one because somebody else may have entered the account with the email it leaves:
 * every session and connection ends, and one a request under way is about to store is refused, as
 * its account is no longer there.
 *
 * Nothing changes when more than one Google account signs in to the two: one of them may be of
 * somebody else, who had the email before or has the one the account leaves.
 */
export async function moveAccountTo(
  queries: Queries,
  accountId: string,
  email: string,
  fingerprintOf: FingerprintOf,
): Promise<void> {
  await queries.transaction(async (tx) => {
    // Held first, as by whoever creates an event for them, and in one order, as two moves at once
    // may hold the same two.
    const held = await tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(or(eq(users.id, accountId), eq(users.email, email)))
      .orderBy(users.id)
      .for('update');
    const account = held.find(({ id }) => id === accountId);
    if (!account) return;
    const replaced = held.map(({ id }) => id);
    if ((await tx.$count(accounts, inArray(accounts.userId, replaced))) > 1) return;

    const id = randomUUID();
    const { name } = [account, ...held].find((one) => one.name !== '') ?? account;
    // Its ID stands in for the email while the account that has it is there.
    await tx.insert(users).values({ ...account, name, id, email: id, emailVerified: true });
    await tx.update(accounts).set({ userId: id }).where(eq(accounts.userId, accountId));
    // Not those of the other account: there, a vote of the email this one leaves may be of whoever
    // has it now.
    const votedWithItsEmail = await tx
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.ownerId, accountId), eq(events.voterIdentity, 'verified')));
    const moved = await tx
      .update(events)
      .set({ ownerId: id, organizerEmail: email })
      .where(inArray(events.ownerId, replaced))
      .returning({ id: events.id });
    await readdressUnsent(
      tx,
      moved.map((event) => event.id),
      email,
    );
    for (const { id: eventId } of votedWithItsEmail) {
      await moveOrganizersVote(tx, eventId, { from: account.email, to: email }, fingerprintOf);
    }
    // After the events: a cancellation their change waited for has written its tombstone.
    await tx
      .update(cancelledEvents)
      .set({ ownerId: id })
      .where(inArray(cancelledEvents.ownerId, replaced));
    await tx.update(voterLists).set({ ownerId: id }).where(inArray(voterLists.ownerId, replaced));
    await deleteWithTheirAccess(tx, replaced);
    await tx.update(users).set({ email }).where(eq(users.id, id));
  });
}
