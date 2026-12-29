import type { EmailType } from '@qando/contracts';
import { and, asc, desc, eq, isNull, or } from 'drizzle-orm';
import type { VoteState } from '@qando/domain';
import type { Database } from '../../db/database.js';
import { optionColumns, optionFromRow } from '../../db/option-row.js';
import {
  cancelledEvents,
  confirmations,
  events,
  notifications,
  options,
  participations,
  users,
} from '../../db/schema.js';
import {
  dropUnsentVotingClosed,
  retryFailedEmail,
  scheduleVotingClosed,
  type EventEmailType,
} from '../../email/outbox.js';
import { ballotIn } from '../participations/participations-repository.js';
import type { EventChange, ManagedEvents, StoredEmail } from './managed-events.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const shownType = {
  summary: 'summary',
  voting_closed: 'voting-closed',
} as const satisfies Record<EventEmailType, EmailType>;
const storedType = {
  summary: 'summary',
  'voting-closed': 'voting_closed',
} as const satisfies Record<EmailType, EventEmailType>;

function storedEmailOf(row: {
  type: EventEmailType;
  status: 'pending' | 'sent' | 'failed';
  sentAt: Date | null;
}): StoredEmail {
  const type = shownType[row.type];
  const { status, sentAt } = row;
  if (status !== 'sent') return { type, status };
  // The table's check keeps `sent_at` set on every sent email, and only on those.
  if (sentAt === null) throw new Error('A sent email is stored without when it was sent');
  return { type, status, sentAt };
}

type FingerprintOf = (eventId: string, email: string) => string;

interface Cast {
  readonly byOrganizer: boolean;
  readonly emailFingerprint: string | null;
}

/**
 * The mark comes first: it holds once the account has another email. The email finds the vote cast
 * with it through the participation link, which has no mark.
 */
function organizersAmong<T extends Cast>(cast: readonly T[], fingerprint: string): T | undefined {
  return (
    cast.find(({ byOrganizer }) => byOrganizer) ??
    cast.find(({ emailFingerprint }) => emailFingerprint === fingerprint)
  );
}

export function createManagedEvents(db: Database, fingerprintOf: FingerprintOf): ManagedEvents {
  return {
    async access(participationId, { tokenHash, ownerId }) {
      const [event] = await db
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.publicId, participationId),
            // The match's type holds at least one of them, so this is never empty.
            or(
              tokenHash === undefined ? undefined : eq(events.managementTokenHash, tokenHash),
              ownerId === undefined ? undefined : eq(events.ownerId, ownerId),
            ),
          ),
        );
      if (event) return { status: 'managed', eventId: event.id };

      const [cancelled] = await db
        .select({ title: cancelledEvents.title })
        .from(cancelledEvents)
        .where(eq(cancelledEvents.publicId, participationId));
      return cancelled
        ? { status: 'cancelled', title: cancelled.title }
        : { status: 'not-managed' };
    },

    ownedBy: (accountId) =>
      db
        .select({
          participationId: events.publicId,
          title: events.title,
          deadline: events.deadline,
          state: events.state,
          closesAt: events.closesAt,
          voters: db.$count(participations, eq(participations.eventId, events.id)),
          createdAt: events.createdAt,
        })
        .from(events)
        .where(eq(events.ownerId, accountId))
        // The ID keeps the order fixed if two events share an instant.
        .orderBy(desc(events.createdAt), desc(events.id)),

    async event({ eventId }) {
      const event = await db.query.events.findFirst({
        where: eq(events.id, eventId),
        columns: {
          title: true,
          timeZone: true,
          deadline: true,
          state: true,
          closesAt: true,
          publicId: true,
          resultsId: true,
          voterIdentity: true,
          organizerEmail: true,
        },
        with: {
          options: { orderBy: asc(options.position) },
          confirmation: { columns: {}, with: { option: true } },
          participations: {
            columns: { byOrganizer: true, emailFingerprint: true },
            with: { votes: { columns: { optionId: true, state: true } } },
          },
        },
      });
      if (!event) return undefined;
      const queued = await db
        .select({
          type: notifications.type,
          status: notifications.status,
          sentAt: notifications.sentAt,
        })
        .from(notifications)
        .where(eq(notifications.eventId, eventId))
        // In the order the type's values are declared: the summary first.
        .orderBy(asc(notifications.type));
      const { organizerEmail, publicId, ...shared } = event;
      const { options: offered, confirmation, participations: cast, ...shown } = shared;
      const own = organizersAmong(cast, fingerprintOf(eventId, organizerEmail));
      return {
        ...shown,
        participationId: publicId,
        options: offered.map(optionFromRow),
        confirmedOption: confirmation ? optionFromRow(confirmation.option) : null,
        votes: cast.map(statesOf),
        organizerVote: own ? statesOf(own) : null,
        emails: queued.map(storedEmailOf),
      };
    },

    retryFailedEmail: ({ eventId }, type, at) =>
      retryFailedEmail(db, { eventId, type: storedType[type], at }),

    cancel: ({ eventId }) =>
      db.transaction(async (tx) => {
        // The delete waits for the votes being stored (they hold the event FOR SHARE) and for an
        // email being sent; everything under the event goes with it, as its keys cascade. A
        // cancellation that waited for another, or for its account's deletion, finds nothing
        // left to delete.
        const [deleted] = await tx.delete(events).where(eq(events.id, eventId)).returning({
          publicId: events.publicId,
          resultsId: events.resultsId,
          title: events.title,
          ownerId: events.ownerId,
        });
        if (!deleted) return undefined;
        await tx.insert(cancelledEvents).values(deleted);
        return deleted.title;
      }),

    change: (work) => db.transaction((tx) => work(changeIn(tx, fingerprintOf))),
  };
}

const statesOf = ({ votes }: { votes: readonly { optionId: string; state: VoteState }[] }) =>
  Object.fromEntries(votes.map(({ optionId, state }): [string, VoteState] => [optionId, state]));

function changeIn(tx: Transaction, fingerprintOf: FingerprintOf): EventChange {
  const castIn = async (eventId: string, organizerEmail: string) => {
    const cast = await tx
      .select({
        id: participations.id,
        byOrganizer: participations.byOrganizer,
        emailFingerprint: participations.emailFingerprint,
      })
      .from(participations)
      .where(eq(participations.eventId, eventId));
    return { cast, own: organizersAmong(cast, fingerprintOf(eventId, organizerEmail)) };
  };

  return {
    async lock({ eventId }) {
      // Waits for the votes being stored: they hold the row FOR SHARE.
      const [event] = await tx
        .select({
          timeZone: events.timeZone,
          state: events.state,
          closesAt: events.closesAt,
          voterIdentity: events.voterIdentity,
          organizerEmail: events.organizerEmail,
          ownerId: events.ownerId,
        })
        .from(events)
        .where(eq(events.id, eventId))
        .for('update');
      if (!event) return undefined;
      // Not joined to the event above: one given to another account while it waited would not be
      // found.
      const [owner] = await tx
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, event.ownerId));
      if (!owner) throw new Error('The event has no owner');
      const offered = await tx
        .select({ id: options.id })
        .from(options)
        .where(eq(options.eventId, eventId))
        .orderBy(asc(options.position));
      const [confirmed] = await tx
        .select({ optionId: confirmations.optionId })
        .from(confirmations)
        .where(eq(confirmations.eventId, eventId));
      const { timeZone, state, closesAt, voterIdentity } = event;
      const { cast, own } = await castIn(eventId, event.organizerEmail);
      return {
        timeZone,
        state,
        closesAt,
        voterIdentity,
        organizerName: owner.name,
        optionIds: offered.map(({ id }) => id),
        confirmedOptionId: confirmed?.optionId ?? null,
        organizerVoted: own !== undefined,
        othersVoted: cast.some((one) => one !== own),
      };
    },

    async votes({ eventId }) {
      const cast = await tx.query.participations.findMany({
        where: eq(participations.eventId, eventId),
        columns: {},
        with: { votes: { columns: { optionId: true, state: true } } },
      });
      return cast.map(statesOf);
    },

    async confirm({ eventId }, optionId) {
      // The keys refuse a second confirmation and an option of another event, should a caller
      // skip the checks.
      await tx.insert(confirmations).values({ eventId, optionId });
      await tx.update(events).set({ state: 'confirmed' }).where(eq(events.id, eventId));
      await dropUnsentVotingClosed(tx, eventId);
    },

    async setClosing({ eventId }, { state, deadline, closesAt }) {
      const [event] = await tx
        .update(events)
        .set({ state, deadline, closesAt })
        .where(eq(events.id, eventId))
        .returning({ organizerEmail: events.organizerEmail });
      // Cancelling and deleting its account wait for the lock this change holds; the scheduled
      // deletion skips an event being changed.
      if (!event) throw new Error('The event to change is gone');
      await scheduleVotingClosed(tx, { eventId, recipient: event.organizerEmail, closesAt });
    },

    async replaceOptions({ eventId }, replacing) {
      // Deleting the options takes the answers alone: the vote would stay, counted and empty.
      await tx.delete(participations).where(eq(participations.eventId, eventId));
      await tx.delete(options).where(eq(options.eventId, eventId));
      await tx
        .insert(options)
        .values(
          replacing.map((option, position) => ({ eventId, position, ...optionColumns(option) })),
        );
    },

    async vote({ eventId }, vote, heldTokenHash) {
      const [event] = await tx
        .select({ email: events.organizerEmail, voterIdentity: events.voterIdentity })
        .from(events)
        .where(eq(events.id, eventId));
      if (!event) throw new Error('The event to vote on is gone');
      const { own } = await castIn(eventId, event.email);
      const held =
        heldTokenHash === undefined
          ? undefined
          : and(
              eq(participations.eventId, eventId),
              eq(participations.editTokenHash, heldTokenHash),
              isNull(participations.emailFingerprint),
            );
      const theirs = own ? eq(participations.id, own.id) : held;
      const [marked] = theirs
        ? await tx
            .update(participations)
            .set({ byOrganizer: true })
            .where(theirs)
            .returning({ id: participations.id })
        : [];
      const emailFingerprint =
        event.voterIdentity === 'verified' ? fingerprintOf(eventId, event.email) : null;
      const [stored] = marked
        ? [marked]
        : await tx
            .insert(participations)
            .values({ eventId, byOrganizer: true, emailFingerprint })
            .returning({ id: participations.id });
      if (!stored) throw new Error('The vote was not stored');
      await ballotIn(tx).replace(eventId, stored.id, vote);
    },
  };
}
