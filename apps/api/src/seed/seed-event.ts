import { randomUUID } from 'node:crypto';
import type { VoterIdentity } from '@qando/contracts';
import { closingInstant, type VoteState } from '@qando/domain';
import { hashCapabilityToken, newCapabilityToken } from '../capability-token.js';
import type { Database } from '../db/database.js';
import {
  cancelledEvents,
  confirmations,
  events,
  notifications,
  options,
  participations,
  users,
  votes,
} from '../db/schema.js';
import { scheduleVotingClosed } from '../email/outbox.js';

/** A string is a whole day, as an ISO date. */
export type OptionSeed =
  | string
  | {
      readonly date: string;
      readonly endDate?: string;
      readonly startTime?: string;
      readonly endTime?: string;
    };

export interface VoteSeed {
  /** Left out on anonymous events. */
  readonly name?: string;
  /** One per option, in the order of the event's options. */
  readonly states: readonly VoteState[];
}

export type Outcome = 'closed early' | { readonly confirmed: number } | 'cancelled';

export interface EventSeed {
  readonly title: string;
  /** In chronological order. */
  readonly options: readonly OptionSeed[];
  /** ISO date; voting closes at its end in `timeZone`. */
  readonly deadline: string;
  /** IANA name; `Europe/Madrid` when left out. */
  readonly timeZone?: string;
  readonly anonymous?: boolean;
  /** Told only where `anonymous` does not say it: an event that asks its voters for an email. */
  readonly voterIdentity?: VoterIdentity;
  readonly note?: string;
  readonly organizer?: { readonly name: string; readonly email: string };
  readonly votes?: readonly VoteSeed[];
  /** Open (or closed by its deadline) when left out; `confirmed` is its option's position. */
  readonly outcome?: Outcome;
  /**
   * The summary email to the organizer, as the outbox left it; none when left out. An open
   * event's "voting closed" is queued for its closing, as creating it does.
   */
  readonly emails?: { readonly summary?: 'sent' | 'failed' };
  /** The database's time when left out, and the summary is then queued at the API's. */
  readonly createdAt?: Date;
}

/** The attempts the outbox has made in each state: it gives up after the fifth. */
const attemptsIn = { sent: 1, failed: 5 } as const;

export interface SeededEvent {
  readonly title: string;
  readonly publicId: string;
  readonly resultsId: string;
  /** Only its hash is stored. */
  readonly managementToken: string;
  /** In the order of the seed's options. */
  readonly optionIds: readonly string[];
  /** In the seed's order; `token` is the edit-vote link's. */
  readonly votes: readonly { readonly name?: string; readonly token: string }[];
  /** Cancelled events keep only their participation and results links. */
  readonly cancelled: boolean;
  /** Null for a cancelled event, which has no row. */
  readonly eventId: string | null;
}

/**
 * In one transaction: a seed that breaks a rule of the database (two preferred options, a
 * degenerate range) stores nothing. A cancelled event is stored as what is left of one: its title
 * behind its links.
 */
export async function seedEvent(db: Database, seed: EventSeed): Promise<SeededEvent> {
  const links = {
    title: seed.title,
    publicId: newCapabilityToken(),
    resultsId: newCapabilityToken(),
    managementToken: newCapabilityToken(),
  };
  if (seed.outcome === 'cancelled') {
    await db
      .insert(cancelledEvents)
      .values({ publicId: links.publicId, resultsId: links.resultsId, title: seed.title });
    return { ...links, optionIds: [], votes: [], cancelled: true, eventId: null };
  }

  const timeZone = seed.timeZone ?? 'Europe/Madrid';
  const outcome = seed.outcome;
  const organizer = seed.organizer ?? { name: 'Ana', email: 'ana@example.com' };
  const closesAt = closingInstant(seed.deadline, timeZone);
  return db.transaction(async (tx) => {
    const ownerId = await ownerOf(tx, organizer);
    const { id: eventId } = onlyRow(
      await tx
        .insert(events)
        .values({
          publicId: links.publicId,
          resultsId: links.resultsId,
          ownerId,
          managementTokenHash: hashCapabilityToken(links.managementToken),
          organizerEmail: organizer.email,
          title: seed.title,
          note: seed.note ?? null,
          timeZone,
          deadline: seed.deadline,
          closesAt,
          anonymous: seed.anonymous ?? false,
          voterIdentity: seed.voterIdentity ?? null,
          createdAt: seed.createdAt,
          state:
            outcome === 'closed early' ? 'closed' : outcome === undefined ? 'open' : 'confirmed',
        })
        .returning({ id: events.id }),
    );

    const offered = await tx
      .insert(options)
      .values(seed.options.map((option, position) => ({ eventId, position, ...slot(option) })))
      .returning({ id: options.id, position: options.position });
    const optionIds = offered.toSorted((a, b) => a.position - b.position).map(({ id }) => id);
    const optionAt = (position: number): string => {
      const id = optionIds[position];
      if (id === undefined) throw new Error(`"${seed.title}" has no option ${position}`);
      return id;
    };

    const storedVotes: { name?: string; token: string }[] = [];
    for (const vote of seed.votes ?? []) {
      if (vote.states.length !== optionIds.length) {
        throw new Error(`A vote of "${seed.title}" must answer each of its options once`);
      }
      const token = newCapabilityToken();
      const { id: participationId } = onlyRow(
        await tx
          .insert(participations)
          .values({ eventId, name: vote.name ?? null, editTokenHash: hashCapabilityToken(token) })
          .returning({ id: participations.id }),
      );
      await tx.insert(votes).values(
        vote.states.map((state, position) => ({
          participationId,
          optionId: optionAt(position),
          eventId,
          state,
        })),
      );
      storedVotes.push(vote.name === undefined ? { token } : { name: vote.name, token });
    }

    if (typeof outcome === 'object') {
      await tx.insert(confirmations).values({ eventId, optionId: optionAt(outcome.confirmed) });
    }

    if (outcome === undefined) {
      await scheduleVotingClosed(tx, { eventId, recipient: organizer.email, closesAt });
    }
    const summary = seed.emails?.summary;
    if (summary !== undefined) {
      const queuedAt = seed.createdAt ?? new Date();
      await tx.insert(notifications).values({
        eventId,
        type: 'summary',
        recipient: organizer.email,
        scheduledAt: queuedAt,
        status: summary,
        attempts: attemptsIn[summary],
        sentAt: summary === 'sent' ? queuedAt : null,
      });
    }
    return { ...links, optionIds, votes: storedVotes, cancelled: false, eventId };
  });
}

/** The email is compared as Better Auth stores it, lowercase. */
async function ownerOf(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  organizer: { readonly name: string; readonly email: string },
): Promise<string> {
  const email = organizer.email.trim().toLowerCase();
  const { id } = onlyRow(
    await tx
      .insert(users)
      .values({ id: randomUUID(), name: organizer.name, email, emailVerified: true })
      .onConflictDoUpdate({ target: users.email, set: { name: organizer.name } })
      .returning({ id: users.id }),
  );
  return id;
}

function onlyRow<Row>(rows: readonly Row[]): Row {
  const [row] = rows;
  if (row === undefined) throw new Error('The insert answered no row');
  return row;
}

function slot(option: OptionSeed) {
  if (typeof option === 'string') return { startDate: option };
  return {
    startDate: option.date,
    endDate: option.endDate ?? null,
    startTime: option.startTime ?? null,
    endTime: option.endTime ?? null,
  };
}
