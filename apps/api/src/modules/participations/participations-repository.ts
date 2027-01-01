import type { ValidVote } from '@qando/domain';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import {
  cancelledEvents,
  emailProofs,
  events,
  eventVoters,
  options,
  participations,
  votes,
} from '../../db/schema.js';
import type { Queries } from '../auth/whole-requests.js';
import { organizersAmong } from './organizers-vote-repository.js';
import type { FingerprintOf } from './voter-fingerprints.js';
import type { VoterTokens } from './voter-tokens.js';
import type {
  Ballot,
  EmailProof,
  ListBallot,
  Participations,
  VotingEventLookup,
} from './participations.js';

export function createParticipations(
  db: Database,
  fingerprintOf: FingerprintOf,
  tokens: VoterTokens,
): Participations {
  return {
    transaction: (work) =>
      db.transaction((tx) =>
        work({ ...ballotIn(tx, fingerprintOf), voter: voterIn(tx, fingerprintOf, tokens) }),
      ),
  };
}

function participationIn(tx: Queries, fingerprintOf: FingerprintOf) {
  return async (which: SQL | undefined) => {
    const stored = await tx.query.participations.findFirst({
      where: which,
      columns: { id: true, eventId: true, name: true, byOrganizer: true, emailFingerprint: true },
      with: {
        event: { columns: { organizerEmail: true } },
        votes: { columns: { optionId: true, state: true } },
      },
    });
    if (!stored) return undefined;
    const { id, eventId, name, event, votes: states } = stored;
    const answered = Object.fromEntries(states.map(({ optionId, state }) => [optionId, state]));
    const organizers = organizersAmong([stored], fingerprintOf(eventId, event.organizerEmail));
    return {
      id,
      eventId,
      vote: { name, votes: answered },
      byOrganizer: organizers !== undefined,
    };
  };
}

function voterIn(
  tx: Queries,
  fingerprintOf: FingerprintOf,
  tokens: VoterTokens,
): ListBallot['voter'] {
  const participationWhere = participationIn(tx, fingerprintOf);
  return async (eventId, token) => {
    const people = await tx
      .select({ id: eventVoters.id, name: eventVoters.name })
      .from(eventVoters)
      .where(eq(eventVoters.eventId, eventId));
    const voter = tokens.holderAmong(people, token);
    return (
      voter && {
        ...voter,
        participation: await participationWhere(eq(participations.voterId, voter.id)),
      }
    );
  };
}

/** `tx` is a transaction: the locks the ballot takes last until it ends. */
export function ballotIn(tx: Queries, fingerprintOf: FingerprintOf): Ballot {
  const participationWhere = participationIn(tx, fingerprintOf);
  const participationWith = (tokenHash: string) =>
    participationWhere(eq(participations.editTokenHash, tokenHash));

  const proof = async (tokenHash: string): Promise<EmailProof | undefined> => {
    const [stored] = await tx
      .select({ eventId: emailProofs.eventId, emailFingerprint: emailProofs.emailFingerprint })
      .from(emailProofs)
      .where(eq(emailProofs.tokenHash, tokenHash));
    return stored;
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
          voterIdentity: events.voterIdentity,
          voterListName: events.voterListName,
          state: events.state,
          closesAt: events.closesAt,
        })
        .from(events)
        .where(eq(events.publicId, publicId))
        .for('share');
      if (event) {
        const { voterListName, ...voting } = event;
        const offered = await tx
          .select({ id: options.id })
          .from(options)
          .where(eq(options.eventId, event.id))
          .orderBy(asc(options.position));
        return {
          status: 'found',
          event: {
            ...voting,
            hasVoterList: voterListName !== null,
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
    proof,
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
      return (await proof(tokenHash))?.emailFingerprint === emailFingerprint;
    },

    async add(eventId, holder, vote): Promise<string | undefined> {
      const under =
        'voterId' in holder
          ? holder
          : { editTokenHash: holder.tokenHash, emailFingerprint: holder.emailFingerprint };
      // A send of the same holder running at the same time makes this insert wait for it, then do
      // nothing; the participation it stored is then visible.
      const [added] = await tx
        .insert(participations)
        .values({ eventId, name: vote.name, ...under })
        .onConflictDoNothing()
        .returning({ id: participations.id });
      if (!added) return undefined;
      await storeStates(eventId, added.id, vote);
      return added.id;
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
