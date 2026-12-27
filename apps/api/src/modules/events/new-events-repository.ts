import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import type { EventCreated } from '@qando/contracts';
import { type NewEvent, currentState, voterIdentityOf } from '@qando/domain';
import { hashCapabilityToken, newCapabilityToken } from '../../capability-token.js';
import type { Database } from '../../db/database.js';
import { optionColumns, optionFromRow } from '../../db/option-row.js';
import { events, options, users } from '../../db/schema.js';
import { scheduleEmail, scheduleVotingClosed } from '../../email/outbox.js';
import type { EventSending, NewEvents } from './create-event.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * The account is locked first, so two events it creates at once wait for each other: the first
 * may name it, and a repeat of the same token, of the same idempotency key, or of the same event
 * from an assistant, finds the event the first stored. Each event is stamped with the clock's time
 * (`now`), which the counts of an assistant's events are taken on.
 */
export function createNewEvents(db: Database, now: () => Date): NewEvents {
  return {
    create: (ownerId, sending, event, name) =>
      db.transaction(async (tx) => {
        const account = await lockedAccount(tx, ownerId);
        const before = await sentBefore(tx, { ownerId, sending, at: now() });
        if (before) return before;
        const links = await store(tx, { account, name, sending, event, at: now() });
        return links ?? eventHolding(tx, sending.managementToken, ownerId);
      }),
    sentBefore: (ownerId, sending) => sentBefore(db, { ownerId, sending, at: now() }),
    createOnce: (ownerId, event, name, { sameWithinMs, atMost }) =>
      db.transaction(async (tx) => {
        const account = await lockedAccount(tx, ownerId);
        const at = now();
        const same = await sameEvent(tx, ownerId, event, since(at, sameWithinMs));
        const organizerName = account.name || name;
        if (same) return { links: same, organizerName };
        const recent = await tx
          .select({ createdAt: events.createdAt })
          .from(events)
          .where(and(eq(events.ownerId, ownerId), gt(events.createdAt, since(at, atMost.withinMs))))
          .orderBy(asc(events.createdAt));
        const freeing = recent.at(-atMost.count);
        if (freeing) return { retryAt: new Date(freeing.createdAt.getTime() + atMost.withinMs) };
        const sending = { managementToken: newCapabilityToken() };
        const links = await store(tx, { account, name, sending, event, at });
        // Stryker disable next-line all: a new token of 128 random bits is never held already;
        // the check is for the compiler.
        if (!links) throw new Error('A new management token is held already');
        return { links, organizerName };
      }),
    accountName: async (ownerId) => {
      const [account] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, ownerId));
      return account?.name ?? '';
    },
  };
}

const since = (at: Date, ms: number) => new Date(at.getTime() - ms);

interface Account {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

async function lockedAccount(tx: Transaction, ownerId: string): Promise<Account> {
  const [account] = await tx
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, ownerId))
    .for('update');
  if (!account) throw new Error('The account of the session no longer exists');
  return account;
}

async function store(
  tx: Transaction,
  {
    account,
    name,
    sending,
    event,
    at,
  }: {
    account: Account;
    name: string;
    sending: EventSending;
    event: NewEvent;
    at: Date;
  },
): Promise<EventCreated | undefined> {
  const links = { participationId: newCapabilityToken(), resultsId: newCapabilityToken() };
  const [stored] = await tx
    .insert(events)
    .values({
      ownerId: account.id,
      publicId: links.participationId,
      resultsId: links.resultsId,
      managementTokenHash: hashCapabilityToken(sending.managementToken),
      idempotencyKey: sending.idempotencyKey,
      organizerEmail: account.email,
      title: event.title,
      note: event.note,
      timeZone: event.timeZone,
      deadline: event.deadline,
      closesAt: event.closesAt,
      anonymous: event.voterIdentity === 'anonymous',
      voterIdentity: event.voterIdentity,
      createdAt: at,
    })
    // Stryker disable next-line ObjectLiteral: the token's hash is the only unique column a new
    // event can meet held; its links are 128 random bits each.
    .onConflictDoNothing({ target: events.managementTokenHash })
    .returning({ id: events.id });
  if (!stored) return undefined;
  if (!account.name) {
    await tx.update(users).set({ name, updatedAt: new Date() }).where(eq(users.id, account.id));
  }
  await scheduleEmail(tx, { eventId: stored.id, type: 'summary', recipient: account.email, at });
  await scheduleVotingClosed(tx, {
    eventId: stored.id,
    recipient: account.email,
    closesAt: event.closesAt,
  });
  await tx.insert(options).values(
    event.options.map((option, position) => ({
      eventId: stored.id,
      position,
      ...optionColumns(option),
    })),
  );
  return links;
}

async function sentBefore(
  db: Database | Transaction,
  { ownerId, sending, at }: { ownerId: string; sending: EventSending; at: Date },
): Promise<EventCreated | undefined> {
  const { managementToken, idempotencyKey } = sending;
  if (idempotencyKey === undefined) return undefined;
  const [sent] = await db
    .select({
      tokenHash: events.managementTokenHash,
      participationId: events.publicId,
      resultsId: events.resultsId,
      deadline: events.deadline,
      state: events.state,
      closesAt: events.closesAt,
    })
    .from(events)
    .where(and(eq(events.ownerId, ownerId), eq(events.idempotencyKey, idempotencyKey)));
  if (!sent) return undefined;
  const { tokenHash, participationId, resultsId, deadline } = sent;
  const votingOpen = currentState(sent, at) === 'open';
  const opensWithToken = tokenHash === hashCapabilityToken(managementToken);
  return { participationId, resultsId, earlier: { deadline, votingOpen, opensWithToken } };
}

/** The options are compared in their order, which the domain makes chronological. */
async function sameEvent(
  tx: Transaction,
  ownerId: string,
  event: NewEvent,
  after: Date,
): Promise<EventCreated | undefined> {
  const candidates = await tx
    .select({
      id: events.id,
      participationId: events.publicId,
      resultsId: events.resultsId,
      anonymous: events.anonymous,
      voterIdentity: events.voterIdentity,
    })
    .from(events)
    .where(
      and(
        eq(events.ownerId, ownerId),
        eq(events.title, event.title),
        eq(events.deadline, event.deadline),
        eq(events.timeZone, event.timeZone),
        // Two events without a note hold the same note.
        sql`${events.note} is not distinct from ${event.note}`,
        gt(events.createdAt, after),
      ),
    )
    .orderBy(desc(events.createdAt));
  const proposed = JSON.stringify(event.options.map(optionColumns));
  const asking = candidates.filter((stored) => voterIdentityOf(stored) === event.voterIdentity);
  for (const { id, participationId, resultsId } of asking) {
    const rows = await tx
      .select({
        id: options.id,
        startDate: options.startDate,
        endDate: options.endDate,
        startTime: options.startTime,
        endTime: options.endTime,
      })
      .from(options)
      .where(eq(options.eventId, id))
      .orderBy(asc(options.position));
    const stored = JSON.stringify(rows.map((row) => optionColumns(optionFromRow(row))));
    if (stored === proposed) return { participationId, resultsId };
  }
  return undefined;
}

async function eventHolding(
  tx: Transaction,
  managementToken: string,
  ownerId: string,
): Promise<EventCreated | 'taken'> {
  const [holder] = await tx
    .select({
      ownerId: events.ownerId,
      participationId: events.publicId,
      resultsId: events.resultsId,
    })
    .from(events)
    .where(eq(events.managementTokenHash, hashCapabilityToken(managementToken)));
  if (!holder) throw new Error('The event that holds the token is not visible');
  const { participationId, resultsId } = holder;
  return holder.ownerId === ownerId ? { participationId, resultsId } : 'taken';
}
