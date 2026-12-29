import { asc, eq, type SQL } from 'drizzle-orm';
import type { VoteState } from '@qando/domain';
import type { Database } from '../../db/database.js';
import { optionFromRow } from '../../db/option-row.js';
import { cancelledEvents, events, options, participations } from '../../db/schema.js';
import type { ActingOrganizer } from '../management/managed-events.js';
import { organizersAmong } from '../participations/organizers-vote-repository.js';
import type { FingerprintOf } from '../participations/voter-fingerprints.js';
import type { EventResults, ResultsLookup, StoredOrganizerEvent } from './read-results.js';

export function createEventResults(db: Database, fingerprintOf: FingerprintOf): EventResults {
  return {
    async find(resultsId: string): Promise<ResultsLookup> {
      const event = await storedEvent(db, fingerprintOf, eq(events.resultsId, resultsId));
      if (event) return { status: 'found', event };

      const [cancelled] = await db
        .select({ title: cancelledEvents.title })
        .from(cancelledEvents)
        .where(eq(cancelledEvents.resultsId, resultsId));
      if (cancelled) return { status: 'cancelled', title: cancelled.title };

      return (await isParticipationLink(db, resultsId))
        ? { status: 'participation-link' }
        : { status: 'missing' };
    },
    ofOrganizer: ({ eventId }: ActingOrganizer) =>
      storedEvent(db, fingerprintOf, eq(events.id, eventId)),
  };
}

async function storedEvent(
  db: Database,
  fingerprintOf: FingerprintOf,
  where: SQL,
): Promise<StoredOrganizerEvent | undefined> {
  const event = await db.query.events.findFirst({
    where,
    columns: {
      id: true,
      organizerEmail: true,
      title: true,
      note: true,
      deadline: true,
      timeZone: true,
      voterIdentity: true,
      state: true,
      closesAt: true,
    },
    with: {
      owner: { columns: { name: true } },
      options: { orderBy: asc(options.position) },
      confirmation: { columns: {}, with: { option: true } },
      participations: {
        // The ID orders votes cast in the same instant.
        orderBy: [asc(participations.createdAt), asc(participations.id)],
        columns: { name: true, byOrganizer: true, emailFingerprint: true },
        with: { votes: { columns: { optionId: true, state: true } } },
      },
    },
  });
  if (!event) return undefined;
  const { id, organizerEmail, owner, options: offered, confirmation, ...stored } = event;
  const { participations: cast, ...shown } = stored;
  const own = organizersAmong(cast, fingerprintOf(id, organizerEmail));
  return {
    ...shown,
    organizerName: owner.name,
    options: offered.map(optionFromRow),
    confirmedOption: confirmation ? optionFromRow(confirmation.option) : null,
    votes: cast.map(({ name, votes }) => ({ name, votes: statesOf(votes) })),
    organizerVote: own ? statesOf(own.votes) : null,
  };
}

const statesOf = (
  votes: readonly { readonly optionId: string; readonly state: VoteState }[],
): Record<string, VoteState> =>
  Object.fromEntries(votes.map(({ optionId, state }) => [optionId, state]));

async function isParticipationLink(db: Database, id: string): Promise<boolean> {
  const [event] = await db.select({ id: events.id }).from(events).where(eq(events.publicId, id));
  if (event) return true;
  const [cancelled] = await db
    .select({ publicId: cancelledEvents.publicId })
    .from(cancelledEvents)
    .where(eq(cancelledEvents.publicId, id));
  return cancelled !== undefined;
}
