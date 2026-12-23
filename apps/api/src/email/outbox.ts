import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import type { Database } from '../db/database.js';
import { notifications, type notificationType } from '../db/schema.js';
import { describeError } from '../http/error-boundary.js';
import type { EmailContent, SendEmail } from './email.js';

export type EventEmailType = (typeof notificationType.enumValues)[number];

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export interface ScheduledEmail {
  readonly eventId: string;
  readonly type: EventEmailType;
  readonly recipient: string;
  readonly at: Date;
}

/**
 * Queues an event's email in the caller's transaction, so it is undone with the change. One
 * already queued becomes due again as a new one (pending, not tried yet, a new message to mail
 * clients), also when it failed. "Voting closed" does so also once sent, as it is sent once per
 * closing; a sent summary stays sent, as it is sent once per event.
 */
export async function scheduleEmail(
  queries: Database | Transaction,
  { eventId, type, recipient, at }: ScheduledEmail,
): Promise<void> {
  const due = {
    recipient,
    scheduledAt: at,
    status: 'pending',
    attempts: 0,
    lastError: null,
    sentAt: null,
    messageId: randomUUID(),
  } as const;
  await queries
    .insert(notifications)
    .values({ eventId, type, ...due })
    .onConflictDoUpdate({
      target: [notifications.eventId, notifications.type],
      set: due,
      setWhere: sql`${notifications.type} = 'voting_closed' OR ${notifications.status} <> 'sent'`,
    });
}

/**
 * How long after voting closes its email is due. A vote checks the closing with the event held
 * `FOR SHARE` and the outbox reads the votes without waiting for it, so one accepted just before
 * the closing is stored by then and counted. (The outbox cannot lock the event instead: it holds
 * the email's row, and a confirmation holds the event while it drops that row, a deadlock.)
 */
const votingClosedDelayMs = 60_000;

export function scheduleVotingClosed(
  queries: Database | Transaction,
  {
    eventId,
    recipient,
    closesAt,
  }: { readonly eventId: string; readonly recipient: string; readonly closesAt: Date },
): Promise<void> {
  const at = new Date(closesAt.getTime() + votingClosedDelayMs);
  return scheduleEmail(queries, { eventId, type: 'voting_closed', recipient, at });
}

/**
 * For when a date is confirmed: the email would ask to choose one, so a pending one is never sent
 * and a failed one never retried. One being sent meanwhile is dropped only if that attempt fails.
 */
export async function dropUnsentVotingClosed(
  queries: Database | Transaction,
  eventId: string,
): Promise<void> {
  await queries
    .delete(notifications)
    .where(
      and(
        eq(notifications.eventId, eventId),
        eq(notifications.type, 'voting_closed'),
        ne(notifications.status, 'sent'),
      ),
    );
}

/** The failed ones too, for when their organizer asks for them again. */
export async function readdressUnsent(
  queries: Database | Transaction,
  eventIds: readonly string[],
  recipient: string,
): Promise<void> {
  await queries
    .update(notifications)
    .set({ recipient })
    .where(and(inArray(notifications.eventId, [...eventIds]), ne(notifications.status, 'sent')));
}

/**
 * One more attempt for a failed email, when its organizer asks. Its attempts keep counting, so
 * with the automatic waits spent a new failure records it failed at once. Answers whether it had
 * failed; one sent, still being tried or never queued is left as it is.
 */
export async function retryFailedEmail(
  queries: Database | Transaction,
  {
    eventId,
    type,
    at,
  }: { readonly eventId: string; readonly type: EventEmailType; readonly at: Date },
): Promise<boolean> {
  const retried = await queries
    .update(notifications)
    .set({ status: 'pending', scheduledAt: at })
    .where(
      and(
        eq(notifications.eventId, eventId),
        eq(notifications.type, type),
        eq(notifications.status, 'failed'),
      ),
    )
    .returning({ id: notifications.id });
  return retried.length > 0;
}

/**
 * Writes an event's email when it is sent, reading what it needs in the sending transaction.
 * Rejecting counts as a failed attempt, as a refusal of the email server does.
 */
export type ComposeEmail = (
  email: { readonly eventId: string; readonly type: EventEmailType },
  tx: Transaction,
) => Promise<EmailContent>;

export type OutboxLogEntry = {
  readonly level: 'warn' | 'error';
  readonly message: 'Email not sent, to be tried again' | 'Email not sent, given up';
  readonly eventId: string;
  readonly type: EventEmailType;
  /** Attempts made so far, this one included. */
  readonly attempts: number;
} & ReturnType<typeof describeError>;

export interface OutboxSettings {
  readonly db: Database;
  readonly sendEmail: SendEmail;
  readonly compose: ComposeEmail;
  readonly now: () => Date;
  readonly log: (entry: OutboxLogEntry) => void;
}

export interface EmailOutbox {
  /**
   * Sends every email due now, the one due longest first, until none is left. Once `stopping` is
   * aborted, ends after the email in progress, leaving the rest due. With `to`, only the emails to
   * those recipients (the acceptance tests' route). Rejects only when the database cannot be
   * reached.
   */
  sendDue(stopping?: AbortSignal, to?: readonly string[]): Promise<void>;
}

const waitsMs = [1, 5, 15, 60].map((minutes) => minutes * 60_000);

/**
 * Each email is taken with a lock kept while it is written, sent and recorded: another outbox
 * skips it, and if the API stops in between the lock goes and it is sent again at the next start,
 * also when the email server had taken it. Delivery is at least once, as a lost notice is worse
 * than a rare copy; every copy carries the email's id, so mail clients can tell it is the same
 * message.
 */
export function emailOutbox({ db, sendEmail, compose, now, log }: OutboxSettings): EmailOutbox {
  /** Answers whether an email was due, sent or not. */
  const sendNext = (to: readonly string[] | undefined) =>
    db.transaction(async (tx) => {
      const [due] = await tx
        .select({
          id: notifications.id,
          eventId: notifications.eventId,
          type: notifications.type,
          recipient: notifications.recipient,
          attempts: notifications.attempts,
          messageId: notifications.messageId,
        })
        .from(notifications)
        .where(
          and(
            eq(notifications.status, 'pending'),
            lte(notifications.scheduledAt, now()),
            to === undefined ? undefined : inArray(notifications.recipient, [...to]),
          ),
        )
        .orderBy(asc(notifications.scheduledAt))
        .limit(1)
        .for('update', { skipLocked: true });
      if (!due) return false;

      const { eventId, type } = due;
      const attempts = due.attempts + 1;
      const record = (values: Partial<typeof notifications.$inferInsert>) =>
        tx.update(notifications).set(values).where(eq(notifications.id, due.id));

      let stage: 'compose' | 'send' = 'compose';
      try {
        // In a savepoint: a template whose query fails leaves the transaction usable.
        const content = await tx.transaction((template) => compose({ eventId, type }, template));
        stage = 'send';
        await sendEmail({ to: due.recipient, id: due.messageId, ...content });
      } catch (error) {
        const failure = failureOf(error);
        const wait = waitsMs[attempts - 1];
        const lastError = `${stage}: ${failure.code ?? failure.error}`;
        await record(
          wait === undefined
            ? { status: 'failed', attempts, lastError }
            : { attempts, lastError, scheduledAt: new Date(now().getTime() + wait) },
        );
        log({
          level: wait === undefined ? 'error' : 'warn',
          message:
            wait === undefined ? 'Email not sent, given up' : 'Email not sent, to be tried again',
          eventId,
          type,
          attempts,
          ...failure,
        });
        return true;
      }
      await record({ status: 'sent', attempts, lastError: null, sentAt: now() });
      return true;
    });

  return {
    sendDue: async (stopping, to) => {
      while (stopping?.aborted !== true && (await sendNext(to)));
    },
  };
}

/** A code that names a failure without quoting anything: Nodemailer's `EENVELOPE`, a SQLSTATE. */
const plainCode = /^[A-Z0-9_]{1,32}$/;

/** What of a failure may be stored and logged, e.g. the code `EENVELOPE 550`. */
function failureOf(error: unknown): ReturnType<typeof describeError> {
  const described = describeError(error);
  const { code, responseCode } = (error ?? {}) as { code?: unknown; responseCode?: unknown };
  const own = typeof code === 'string' && plainCode.test(code) ? code : described.code;
  const reply = Number.isInteger(responseCode) ? String(responseCode) : undefined;
  const named = [own, reply].filter((part) => part !== undefined).join(' ');
  return { ...described, ...(named !== '' && { code: named }) };
}
