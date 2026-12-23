import { and, inArray, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { cancelledEvents, confirmations, events, options } from '../db/schema.js';
import { deleteNoLongerKept } from '../modules/auth/no-longer-kept.js';

export interface DeletedCounts {
  readonly events: number;
  readonly cancelledEvents: number;
  readonly accounts: number;
}

/** By the calendar in UTC, whatever the database's time zone. */
const sixMonthsBefore = (now: Date) =>
  sql`(${now}::timestamptz at time zone 'UTC' - interval '6 months') at time zone 'UTC'`;

/**
 * The periods are the ones the privacy page states; the API runs it once an hour (`main.ts`). An
 * event's 6 months are counted in its own time zone, from the last day of the confirmed option
 * or, with none, from the deadline; everything under it goes with it (its keys cascade). The
 * accounts go last, so that an account goes in the same run as its last event.
 *
 * Deleting again deletes nothing more, so two runs at once or a run cut off are harmless.
 */
export function deleteExpired(db: Database, now: Date): Promise<DeletedCounts> {
  return db.transaction(async (tx) => {
    // Most of what a request holds is skipped. For the rest, as what changes with a row by its
    // keys, the run is given up rather than wait, and the next one does it: well under the second
    // a request waits before PostgreSQL ends one of two that wait for each other
    // (its deadlock_timeout), so that it is seldom the request.
    await tx.execute(sql`set local lock_timeout = '200ms'`);
    const lastDay = sql`coalesce(
      (select coalesce(${options.endDate}, ${options.startDate})
         from ${confirmations}
         join ${options} on ${options.id} = ${confirmations.optionId}
        where ${confirmations.eventId} = ${events.id}),
      ${events.deadline})`;
    const today = sql`(${now}::timestamptz at time zone ${events.timeZone})::date`;
    const expired = sql`(${lastDay} + interval '6 months')::date < ${today}`;
    // Every change to an event (a confirmation, a new deadline) holds its row while it is made.
    // The expired events are held first, skipping any being changed (left for the next run);
    // then they are checked again by a new statement, which sees what a change committed before
    // they were held: a statement that waited for a row would read the confirmations as they
    // were before it waited.
    const held = await tx
      .select({ id: events.id })
      .from(events)
      .where(expired)
      .for('update', { skipLocked: true });
    const deletedEvents = await tx
      .delete(events)
      .where(
        and(
          inArray(
            events.id,
            held.map(({ id }) => id),
          ),
          expired,
        ),
      )
      .returning({ id: events.id });
    const deletedCancelled = await tx
      .delete(cancelledEvents)
      .where(lt(cancelledEvents.cancelledAt, sixMonthsBefore(now)))
      .returning({ publicId: cancelledEvents.publicId });
    const accounts = await deleteNoLongerKept(tx, now);
    return {
      events: deletedEvents.length,
      cancelledEvents: deletedCancelled.length,
      accounts,
    };
  });
}
