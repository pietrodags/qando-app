import type { ValidVote } from '@qando/domain';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { voterIdentityOf } from '../../db/voter-identity.js';
import {
  cancelledEvents,
  emailProofs,
  events,
  options,
  participations,
  votes,
} from '../../db/schema.js';
import type { Queries } from '../auth/whole-requests.js';
import type {
  Ballot,
  Participations,
  StoredParticipation,
  VotingEventLookup,
} from './participations.js';

export function createParticipations(db: Database): Participations {
  return {
    transaction: (work) => db.transaction((tx) => work(ballotIn(tx))),
  };
}

/** `tx` is a transaction: the locks the ballot takes last until it ends. */
export function ballotIn(tx: Queries): Ballot {
  const participationWhere = async (which: SQL | undefined) => {
    const stored = await tx.query.participations.findFirst({
      where: which,
      columns: { id: true, eventId: true, name: true },
      with: { votes: { columns: { optionId: true, state: true } } },
    });
    if (!stored) return undefined;
    const { id, eventId, name, votes: states } = stored;
    const answered = Object.fromEntries(states.map(({ optionId, state }) => [optionId, state]));
    return { id, eventId, vote: { name, votes: answered } };
  };
  const participationWith = (tokenHash: string) =>
    participationWhere(eq(participations.editTokenHash, tokenHash));

  const confirmedEmail = async (eventId: string, tokenHash: string) => {
    const [proof] = await tx
      .select({ emailFingerprint: emailProofs.emailFingerprint })
      .from(emailProofs)
      .where(and(eq(emailProofs.tokenHash, tokenHash), eq(emailProofs.eventId, eventId)));
    return proof?.emailFingerprint;
  };

  const storeStates = async (eventId: string, participationId: string, vote: ValidVote) => {
    const states = Object.entries(vote.votes).map(([optionId, state]) => ({
      participationId,
      optionId,
      eventId,
      state,
    }));
    if (states.length > 0) await tx.insert(votes).values(states);
  };

  return {
    async event(publicId): Promise<VotingEventLookup> {
      // FOR SHARE and not FOR UPDATE: votes do not wait for each other, only for a change to the
      // event, which waits for them.
      const [event] = await tx
        .select({
          id: events.id,
          anonymous: events.anonymous,
          voterIdentity: events.voterIdentity,
          state: events.state,
          closesAt: events.closesAt,
        })
        .from(events)
        .where(eq(events.publicId, publicId))
        .for('share');
      if (event) {
        const offered = await tx
          .select({ id: options.id })
          .from(options)
          .where(eq(options.eventId, event.id))
          .orderBy(asc(options.position));
        return {
          status: 'found',
          event: {
            ...event,
            voterIdentity: voterIdentityOf(event),
            optionIds: offered.map((option) => option.id),
          },
        };
      }

      const [cancelled] = await tx
        .select({ title: cancelledEvents.title })
        .from(cancelledEvents)
        .where(eq(cancelledEvents.publicId, publicId));
      return cancelled ? { status: 'cancelled', title: cancelled.title } : { status: 'missing' };
    },

    participation: participationWith,
    confirmedEmail,
    participationOf: (eventId, emailFingerprint) =>
      participationWhere(
        and(
          eq(participations.eventId, eventId),
          eq(participations.emailFingerprint, emailFingerprint),
        ),
      ),

    async confirmEmail(eventId, tokenHash, emailFingerprint): Promise<boolean> {
      await tx
        .insert(emailProofs)
        .values({ eventId, tokenHash, emailFingerprint })
        .onConflictDoNothing();
      return (await confirmedEmail(eventId, tokenHash)) === emailFingerprint;
    },

    async add(
      eventId,
      tokenHash,
      vote,
      emailFingerprint,
    ): Promise<StoredParticipation | undefined> {
      // A send with the same token or the same email running at the same time makes this insert
      // wait for it, then do nothing; the participation it stored is then visible.
      const [added] = await tx
        .insert(participations)
        .values({ eventId, name: vote.name, editTokenHash: tokenHash, emailFingerprint })
        .onConflictDoNothing()
        .returning({ id: participations.id, eventId: participations.eventId });
      if (!added) {
        const earlier = await participationWith(tokenHash);
        if (!earlier && emailFingerprint === undefined) {
          throw new Error('The conflicting participation is not visible');
        }
        return earlier;
      }
      await storeStates(eventId, added.id, vote);
      return { ...added, vote };
    },

    async replace(eventId, participationId, vote): Promise<void> {
      // Updating the row first locks it: an edit of the same vote running at the same time waits
      // here until this one is stored, then replaces it in turn (the last one wins).
      const [updated] = await tx
        .update(participations)
        .set({ name: vote.name, updatedAt: sql`now()` })
        .where(and(eq(participations.id, participationId), eq(participations.eventId, eventId)))
        .returning({ id: participations.id });
      if (!updated) throw new Error('The participation to replace is not of this event');
      await tx
        .delete(votes)
        .where(and(eq(votes.participationId, participationId), eq(votes.eventId, eventId)));
      await storeStates(eventId, participationId, vote);
    },
  };
}
