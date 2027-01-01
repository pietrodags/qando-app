import { eq } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import {
  confirmations,
  emailProofs,
  eventVoters,
  notifications,
  options,
  participations,
  votes,
} from '../db/schema.js';

export interface StoredRows {
  readonly options: number;
  readonly participations: number;
  readonly votes: number;
  readonly confirmations: number;
  readonly emails: number;
  readonly emailProofs: number;
  readonly voters: number;
}

/**
 * Every table that hangs from an event: the tests of cancelling and of the scheduled deletion
 * check with it that nothing is left behind.
 */
export async function storedRows(db: Database, eventId: string): Promise<StoredRows> {
  const [
    optionRows,
    participationRows,
    voteRows,
    confirmationRows,
    emailRows,
    proofRows,
    voterRows,
  ] = await Promise.all([
    db.$count(options, eq(options.eventId, eventId)),
    db.$count(participations, eq(participations.eventId, eventId)),
    db.$count(votes, eq(votes.eventId, eventId)),
    db.$count(confirmations, eq(confirmations.eventId, eventId)),
    db.$count(notifications, eq(notifications.eventId, eventId)),
    db.$count(emailProofs, eq(emailProofs.eventId, eventId)),
    db.$count(eventVoters, eq(eventVoters.eventId, eventId)),
  ]);
  return {
    options: optionRows,
    participations: participationRows,
    votes: voteRows,
    confirmations: confirmationRows,
    emails: emailRows,
    emailProofs: proofRows,
    voters: voterRows,
  };
}
