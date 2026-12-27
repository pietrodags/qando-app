import { randomUUID } from 'node:crypto';
import type { EventCreated } from '@qando/contracts';
import { closingInstant, validateNewEvent, type NewEvent, type NewEventInput } from '@qando/domain';
import { asc, eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken, newCapabilityToken } from '../../capability-token.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { events, notifications, options, users } from '../../db/schema.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import { movingClock } from '../../test/moving-clock.js';
import {
  testDependencies,
  testSessionCookie,
  testTrustedOrigin,
} from '../../test/test-dependencies.js';
import { createManagedEvents } from '../management/managed-events-repository.js';
import { createPublicEvents } from '../public-events/public-events-repository.js';
import { createNewEvents } from './new-events-repository.js';

// 10:00 in Madrid on 15 June 2026.
const morning = new Date('2026-06-15T08:00:00Z');

interface SentOption {
  dates: { kind: 'single'; date: string } | { kind: 'range'; start: string; end: string };
  time: null | { kind: 'single'; at: string } | { kind: 'range'; start: string; end: string };
}

const wholeDay = (date: string): SentOption => ({ dates: { kind: 'single', date }, time: null });
const daysFromJuly = (count: number): SentOption[] =>
  Array.from({ length: count }, (_, index) =>
    wholeDay(new Date(Date.UTC(2026, 6, 1 + index)).toISOString().slice(0, 10)),
  );

const onTheSixth = (time: SentOption['time']): SentOption => ({
  dates: { kind: 'single', date: '2026-07-06' },
  time,
});

const cena = {
  title: 'Cena de verano',
  organizerName: 'Ana',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  note: 'Trae postre.',
  anonymous: false,
  // Sent out of order: stored by day, then by time.
  options: [
    onTheSixth({ kind: 'range', start: '20:00', end: '22:00' }),
    { dates: { kind: 'range', start: '2026-07-10', end: '2026-07-12' }, time: null },
    onTheSixth({ kind: 'single', at: '18:00' }),
  ] satisfies SentOption[],
};

describe('POST /api/events against PostgreSQL', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await runMigrations(pool);
    db = createDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const lastUpdate = new Date('2026-06-01T08:00:00Z');

  async function storeAccount(name = ''): Promise<string> {
    const id = randomUUID();
    await db.insert(users).values({
      id,
      name,
      email: `${id}@example.com`,
      emailVerified: true,
      updatedAt: lastUpdate,
    });
    return id;
  }

  const app = () =>
    createApp({
      ...testDependencies({ now: morning }),
      newEvents: createNewEvents(db, () => morning),
      publicEvents: createPublicEvents(db),
      managedEvents: createManagedEvents(db),
    });

  const createAs = (accountId: string, body: unknown, token = newCapabilityToken()) =>
    request(app())
      .post('/api/events')
      .set('Cookie', `${testSessionCookie}=${accountId}`)
      .set('Origin', testTrustedOrigin)
      .set('X-Management-Token', token)
      .send(body as object);

  const createWith = (key: string, accountId: string, body: unknown, token?: string) =>
    createAs(accountId, body, token).set('Idempotency-Key', key);

  const eventsOf = (accountId: string) =>
    db.select().from(events).where(eq(events.ownerId, accountId));

  const emailsOf = (accountId: string) =>
    db
      .select({
        type: notifications.type,
        recipient: notifications.recipient,
        scheduledAt: notifications.scheduledAt,
        status: notifications.status,
        attempts: notifications.attempts,
      })
      .from(notifications)
      .innerJoin(events, eq(events.id, notifications.eventId))
      .where(eq(events.ownerId, accountId));

  const accountOf = async (accountId: string) =>
    (
      await db
        .select({ name: users.name, updatedAt: users.updatedAt })
        .from(users)
        .where(eq(users.id, accountId))
    )[0];

  const nameOf = async (accountId: string) => (await accountOf(accountId))?.name;

  const optionsOf = async (accountId: string) =>
    await db
      .select({ id: options.id })
      .from(options)
      .innerJoin(events, eq(events.id, options.eventId))
      .where(eq(events.ownerId, accountId));

  it('stores the event and its options in order, owned by the account, behind its new links', async () => {
    const ana = await storeAccount();
    const token = newCapabilityToken();

    const response = await createAs(ana, cena, token);

    expect(response.status).toBe(201);
    const links = response.body as EventCreated;
    const [stored, ...others] = await eventsOf(ana);
    expect(others).toEqual([]);
    expect(stored).toMatchObject({
      publicId: links.participationId,
      resultsId: links.resultsId,
      managementTokenHash: hashCapabilityToken(token),
      organizerEmail: `${ana}@example.com`,
      title: 'Cena de verano',
      note: 'Trae postre.',
      timeZone: 'Europe/Madrid',
      deadline: '2026-07-01',
      closesAt: closingInstant('2026-07-01', 'Europe/Madrid'),
      anonymous: false,
      voterIdentity: 'named',
      state: 'open',
    });
    const offered = await db
      .select({
        position: options.position,
        startDate: options.startDate,
        endDate: options.endDate,
        startTime: options.startTime,
        endTime: options.endTime,
      })
      .from(options)
      .where(eq(options.eventId, stored?.id ?? ''))
      .orderBy(asc(options.position));
    expect(offered).toEqual([
      { position: 0, startDate: '2026-07-06', endDate: null, startTime: '18:00:00', endTime: null },
      {
        position: 1,
        startDate: '2026-07-06',
        endDate: null,
        startTime: '20:00:00',
        endTime: '22:00:00',
      },
      {
        position: 2,
        startDate: '2026-07-10',
        endDate: '2026-07-12',
        startTime: null,
        endTime: null,
      },
    ]);
  });

  it.each([
    ['anonymous', { anonymous: true }],
    ['named', { anonymous: false, voterIdentity: 'named' }],
    ['verified', { anonymous: false, voterIdentity: 'verified' }],
  ])('stores what it asks of its voters: %s', async (voterIdentity, asked) => {
    const ana = await storeAccount();

    const { participationId } = (await createAs(ana, { ...cena, ...asked })).body as EventCreated;

    const { anonymous } = asked;
    expect(await eventsOf(ana)).toMatchObject([{ anonymous, voterIdentity }]);
    const voting = await request(app()).get(`/api/public/events/${participationId}`);
    expect(voting.body).toMatchObject({ anonymous, voterIdentity });
  });

  it('queues the summary to the account, due at once, and "voting closed" for the closing', async () => {
    const ana = await storeAccount();

    await createAs(ana, cena);

    expect(await emailsOf(ana)).toEqual(
      expect.arrayContaining([
        {
          type: 'summary',
          recipient: `${ana}@example.com`,
          scheduledAt: morning,
          status: 'pending',
          attempts: 0,
        },
        {
          type: 'voting_closed',
          recipient: `${ana}@example.com`,
          // A minute after the deadline's 23:59:59.999 in Madrid.
          scheduledAt: new Date('2026-07-01T22:00:59.999Z'),
          status: 'pending',
          attempts: 0,
        },
      ]),
    );
    expect(await emailsOf(ana)).toHaveLength(2);
  });

  it('opens the voting page with the participation link and the management page with the token', async () => {
    const ana = await storeAccount();
    const token = newCapabilityToken();
    const links = (await createAs(ana, cena, token)).body as EventCreated;

    const voting = await request(app()).get(`/api/public/events/${links.participationId}`);
    const managed = await request(app())
      .get(`/api/events/${links.participationId}`)
      .set('X-Management-Token', token);

    expect(voting.status).toBe(200);
    expect(voting.body).toMatchObject({ title: 'Cena de verano', organizerName: 'Ana' });
    expect(managed.status).toBe(200);
    expect(managed.body).toMatchObject({
      participationId: links.participationId,
      resultsId: links.resultsId,
      state: 'open',
    });
  });

  it('gives the name it is sent with to an account without one, stamped as changed', async () => {
    const ana = await storeAccount();

    await createAs(ana, { ...cena, organizerName: '  Ana ' });

    const account = await accountOf(ana);
    expect(account?.name).toBe('Ana');
    expect(account?.updatedAt.getTime()).toBeGreaterThan(lastUpdate.getTime());
  });

  it.each([
    ['another, from a page opened before it changed', 'Ana'],
    ['none', undefined],
  ])(
    'goes in the name of an account that has one, left as it was, when sent with %s',
    async (_case, organizerName) => {
      const ana = await storeAccount('Ana María');

      const response = await createAs(ana, { ...cena, organizerName });

      expect(response.status).toBe(201);
      expect(await accountOf(ana)).toEqual({ name: 'Ana María', updatedAt: lastUpdate });
      const { participationId } = response.body as EventCreated;
      const voting = await request(app()).get(`/api/public/events/${participationId}`);
      expect(voting.body).toMatchObject({ organizerName: 'Ana María' });
    },
  );

  it('gives every event links of its own', async () => {
    const ana = await storeAccount();

    const first = (await createAs(ana, cena)).body as EventCreated;
    const second = (await createAs(ana, cena)).body as EventCreated;

    const all = [first, second].flatMap(Object.values);
    expect(new Set(all).size).toBe(4);
    expect(await eventsOf(ana)).toHaveLength(2);
  });

  it('answers a send repeated with the same token with the event it stored, and stores nothing more', async () => {
    const ana = await storeAccount();
    const token = newCapabilityToken();

    const first = await createAs(ana, cena, token);
    const again = await createAs(ana, cena, token);

    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await eventsOf(ana)).toHaveLength(1);
    expect(await optionsOf(ana)).toHaveLength(3);
    expect(await emailsOf(ana)).toHaveLength(2);
  });

  it('stores one event for two sends with the same token at once', async () => {
    const ana = await storeAccount();
    const token = newCapabilityToken();

    const answers = await Promise.all([createAs(ana, cena, token), createAs(ana, cena, token)]);

    expect(answers.map((answer) => answer.status)).toEqual([201, 201]);
    expect(answers[1].body).toEqual(answers[0].body);
    expect(await eventsOf(ana)).toHaveLength(1);
    expect(await optionsOf(ana)).toHaveLength(3);
  });

  describe('sent again with the same idempotency key', () => {
    const { deadline } = cena;

    it('and another token, is answered with the event stored, which only the first token opens', async () => {
      const ana = await storeAccount();
      const key = newCapabilityToken();
      const [token, another] = [newCapabilityToken(), newCapabilityToken()];
      const first = await createWith(key, ana, cena, token);

      const again = await createWith(key, ana, cena, another);

      expect(again.status).toBe(201);
      expect(again.body).toEqual({
        ...(first.body as EventCreated),
        earlier: { deadline, votingOpen: true, opensWithToken: false },
      });
      expect(await eventsOf(ana)).toHaveLength(1);
      expect(await optionsOf(ana)).toHaveLength(3);
      expect(await emailsOf(ana)).toHaveLength(2);
      const { participationId } = first.body as EventCreated;
      const opened = (sent: string) =>
        request(app()).get(`/api/events/${participationId}`).set('X-Management-Token', sent);
      expect((await opened(token)).status).toBe(200);
      expect((await opened(another)).status).toBe(403);
    });

    it('and the same token, says that it opens the event', async () => {
      const ana = await storeAccount();
      const key = newCapabilityToken();
      const token = newCapabilityToken();

      const first = await createWith(key, ana, cena, token);
      const again = await createWith(key, ana, cena, token);

      expect(first.body).not.toHaveProperty('earlier');
      expect(again.body).toEqual({
        ...(first.body as EventCreated),
        earlier: { deadline, votingOpen: true, opensWithToken: true },
      });
      expect(await eventsOf(ana)).toHaveLength(1);
    });

    it('at once, with two tokens, is stored once', async () => {
      const ana = await storeAccount();
      const key = newCapabilityToken();

      const answers = await Promise.all([createWith(key, ana, cena), createWith(key, ana, cena)]);

      expect(answers.map((answer) => answer.status)).toEqual([201, 201]);
      expect(await eventsOf(ana)).toHaveLength(1);
      expect(await emailsOf(ana)).toHaveLength(2);
    });

    it('is the event stored, with its deadline as it is now, whatever is sent', async () => {
      const ana = await storeAccount();
      const key = newCapabilityToken();
      const { participationId } = (await createWith(key, ana, cena)).body as EventCreated;
      await db.update(events).set({ deadline: '2026-07-03' }).where(eq(events.ownerId, ana));

      const again = await createWith(key, ana, { ...cena, deadline: '2026-07-02' });

      expect(again.body).toMatchObject({ participationId, earlier: { deadline: '2026-07-03' } });
      expect(await eventsOf(ana)).toHaveLength(1);
    });

    it('is the event stored also once its deadline has gone past, and refused if none was', async () => {
      const ana = await storeAccount();
      const key = newCapabilityToken();
      const { participationId } = (await createWith(key, ana, cena)).body as EventCreated;
      const past = { ...cena, deadline: '2026-06-14' };

      const again = await createWith(key, ana, past);
      const never = await createWith(newCapabilityToken(), ana, past);

      expect(again.status).toBe(201);
      expect(again.body).toMatchObject({ participationId, earlier: { deadline } });
      expect(never.status).toBe(400);
      expect(await eventsOf(ana)).toHaveLength(1);
    });

    it('says that voting is over once the event is closed, or its time to vote is', async () => {
      const ana = await storeAccount();
      const [closed, late] = [newCapabilityToken(), newCapabilityToken()];
      const earlierOf = async (key: string) =>
        ((await createWith(key, ana, cena)).body as EventCreated).earlier;
      const { participationId } = (await createWith(closed, ana, cena)).body as EventCreated;
      const second = (await createWith(late, ana, cena)).body as EventCreated;
      await db.update(events).set({ state: 'closed' }).where(eq(events.publicId, participationId));
      await db
        .update(events)
        .set({ closesAt: morning })
        .where(eq(events.publicId, second.participationId));

      expect(await earlierOf(closed)).toMatchObject({ votingOpen: false });
      expect(await earlierOf(late)).toMatchObject({ votingOpen: false });
    });

    it('is an event of its own for another account', async () => {
      const ana = await storeAccount();
      const bea = await storeAccount();
      const key = newCapabilityToken();
      const first = (await createWith(key, ana, cena)).body as EventCreated;

      const hers = (await createWith(key, bea, cena)).body as EventCreated;

      expect(hers.participationId).not.toBe(first.participationId);
      expect(hers).not.toHaveProperty('earlier');
      expect(await eventsOf(ana)).toHaveLength(1);
      expect(await eventsOf(bea)).toHaveLength(1);
    });
  });

  it('stores the same event sent with another key, or with none, as another one', async () => {
    const ana = await storeAccount();

    await createWith(newCapabilityToken(), ana, cena);
    await createWith(newCapabilityToken(), ana, cena);
    await createAs(ana, cena);
    await createAs(ana, cena);

    expect(await eventsOf(ana)).toHaveLength(4);
  });

  it('refuses the token of another account’s event, storing nothing and naming no account', async () => {
    const ana = await storeAccount();
    const bea = await storeAccount();
    const token = newCapabilityToken();
    const first = (await createAs(ana, cena, token)).body as EventCreated;

    const taken = await createAs(bea, { ...cena, organizerName: 'Bea' }, token);

    expect(taken.status).toBe(400);
    expect(taken.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The event was rejected',
        details: [{ code: 'MANAGEMENT_TOKEN_TAKEN' }],
      },
    });
    expect(await eventsOf(bea)).toEqual([]);
    expect(await nameOf(bea)).toBe('');
    expect(await eventsOf(ana)).toMatchObject([{ publicId: first.participationId }]);
  });

  it('stores one event for two accounts sending the same token at once, refusing the other', async () => {
    const ana = await storeAccount();
    const bea = await storeAccount();
    const token = newCapabilityToken();

    const answers = await Promise.all([createAs(ana, cena, token), createAs(bea, cena, token)]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 400]);
    const stored = await db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.managementTokenHash, hashCapabilityToken(token)));
    expect(stored).toHaveLength(1);
  });

  it.each([
    ['61 options', { options: daysFromJuly(61) }],
    ['a date beyond twelve months', { options: [wholeDay('2027-07-01')] }],
    ['a date before today', { options: [wholeDay('2026-06-14')] }],
    ['minutes off the quarters', { options: [onTheSixth({ kind: 'single', at: '18:10' })] }],
    ['two equal options', { options: [wholeDay('2026-07-06'), wholeDay('2026-07-06')] }],
    [
      'a time range that ends first',
      { options: [onTheSixth({ kind: 'range', start: '20:00', end: '19:00' })] },
    ],
    [
      'a time range within one clock hour',
      { options: [onTheSixth({ kind: 'range', start: '20:00', end: '20:30' })] },
    ],
    ['a deadline before today', { deadline: '2026-06-14' }],
    ['no title', { title: ' ' }],
    ['a note too long', { note: 'a'.repeat(151) }],
    ['a body that breaks the contract', { timeZone: 'Europe/Atlantis' }],
  ])('stores nothing for an event with %s, and names no account', async (_name, change) => {
    const ana = await storeAccount();

    const response = await createAs(ana, { ...cena, ...change });

    expect(response.status).toBe(400);
    expect(await eventsOf(ana)).toEqual([]);
    expect(await nameOf(ana)).toBe('');
  });

  describe('for an assistant, which sends no token (createOnce)', () => {
    const rules = { sameWithinMs: 10 * 60_000, atMost: { count: 10, withinMs: 60 * 60_000 } };
    const minute = 60_000;

    const checked = (changes: Partial<NewEventInput> = {}): NewEvent => {
      const validation = validateNewEvent({ ...cena, ...changes }, morning);
      if (!validation.ok) throw new Error('The event of the test breaks a rule');
      return validation.event;
    };

    const onAClock = () => {
      const clock = movingClock(morning);
      return { clock, newEvents: createNewEvents(db, clock.now) };
    };

    it('stores the event with a management token of its own, stamped at the clock’s time, queues its emails and answers its links', async () => {
      const ana = await storeAccount('Ana');
      const { clock, newEvents } = onAClock();
      clock.advance(minute);

      const answer = await newEvents.createOnce(ana, checked(), 'Ana', rules);

      const [stored] = await eventsOf(ana);
      expect(answer).toEqual({
        links: { participationId: stored?.publicId, resultsId: stored?.resultsId },
        organizerName: 'Ana',
      });
      expect(stored?.createdAt).toEqual(clock.now());
      expect(stored?.managementTokenHash).toMatch(/^.{20,}$/);
      expect((await emailsOf(ana)).map(({ type }) => type).sort()).toEqual([
        'summary',
        'voting_closed',
      ]);
      expect(await optionsOf(ana)).toHaveLength(3);
    });

    it('stamps an event sent with a token at the clock’s time too', async () => {
      const ana = await storeAccount('Ana');
      const { clock, newEvents } = onAClock();
      clock.advance(minute);

      await newEvents.create(ana, { managementToken: newCapabilityToken() }, checked(), 'Ana');

      expect((await eventsOf(ana)).map(({ createdAt }) => createdAt)).toEqual([clock.now()]);
    });

    it('answers the same event again within 10 minutes with the first one, storing and queuing nothing more', async () => {
      const ana = await storeAccount('Ana');
      const { clock, newEvents } = onAClock();
      const first = await newEvents.createOnce(ana, checked(), 'Ana', rules);
      clock.advance(10 * minute - 1);

      const again = await newEvents.createOnce(ana, checked(), 'Ana', rules);

      expect(again).toEqual(first);
      expect(await eventsOf(ana)).toHaveLength(1);
      expect(await emailsOf(ana)).toHaveLength(2);
    });

    it('answers the same event without a note again with the first one', async () => {
      const ana = await storeAccount('Ana');
      const { newEvents } = onAClock();
      const first = await newEvents.createOnce(ana, checked({ note: '' }), 'Ana', rules);

      expect(await newEvents.createOnce(ana, checked({ note: '' }), 'Ana', rules)).toEqual(first);
      expect(await eventsOf(ana)).toHaveLength(1);
    });

    it('stores the same event again from 10 minutes on', async () => {
      const ana = await storeAccount('Ana');
      const { clock, newEvents } = onAClock();
      const first = await newEvents.createOnce(ana, checked(), 'Ana', rules);
      clock.advance(10 * minute);

      const again = await newEvents.createOnce(ana, checked(), 'Ana', rules);

      expect(again).not.toEqual(first);
      expect(await eventsOf(ana)).toHaveLength(2);
    });

    it.each([
      ['another title', { title: 'Cena de otoño' }],
      ['another deadline', { deadline: '2026-07-02' }],
      ['one option less', { options: cena.options.slice(1) }],
      [
        'another time',
        { options: [onTheSixth({ kind: 'single', at: '18:15' }), ...cena.options.slice(1)] },
      ],
      ['another time zone', { timeZone: 'America/New_York' }],
      ['voting without names', { anonymous: true }],
      ['voters who confirm an email', { voterIdentity: 'verified' }],
      ['another note', { note: 'Otra nota.' }],
      ['no note', { note: '' }],
    ] as const)('stores an event with %s as a new one', async (_case, changes) => {
      const ana = await storeAccount('Ana');
      const { newEvents } = onAClock();
      const first = await newEvents.createOnce(ana, checked(), 'Ana', rules);

      const other = await newEvents.createOnce(ana, checked(changes), 'Ana', rules);

      expect(other).not.toEqual(first);
      expect(await eventsOf(ana)).toHaveLength(2);
    });

    describe('of an event stored with `anonymous` alone', () => {
      const storedAlone = async (anonymous: boolean) => {
        const ana = await storeAccount('Ana');
        const { newEvents } = onAClock();
        const first = await newEvents.createOnce(ana, checked({ anonymous }), 'Ana', rules);
        await db.update(events).set({ voterIdentity: null }).where(eq(events.ownerId, ana));
        return { ana, first, newEvents };
      };

      it.each([
        ['anonymous', true],
        ['named', false],
      ] as const)(
        'answers it again when the same is asked: %s',
        async (voterIdentity, anonymous) => {
          const { ana, first, newEvents } = await storedAlone(anonymous);
          const same = checked({ anonymous, voterIdentity });

          expect(await newEvents.createOnce(ana, same, 'Ana', rules)).toEqual(first);
          expect(await eventsOf(ana)).toHaveLength(1);
        },
      );

      it.each(['anonymous', 'verified'] as const)(
        'stores another when a named one asks to be %s',
        async (voterIdentity) => {
          const { ana, first, newEvents } = await storedAlone(false);
          const other = checked({ anonymous: voterIdentity === 'anonymous', voterIdentity });

          expect(await newEvents.createOnce(ana, other, 'Ana', rules)).not.toEqual(first);
          expect(await eventsOf(ana)).toHaveLength(2);
        },
      );
    });

    it('answers the same event created in the web with its links', async () => {
      const ana = await storeAccount('Ana');
      const { newEvents } = onAClock();
      const fromTheWeb = await newEvents.create(
        ana,
        { managementToken: newCapabilityToken() },
        checked(),
        'Ana',
      );

      expect(await newEvents.createOnce(ana, checked(), 'Ana', rules)).toEqual({
        links: fromTheWeb,
        organizerName: 'Ana',
      });
      expect(await eventsOf(ana)).toHaveLength(1);
    });

    it('never answers another account’s event', async () => {
      const ana = await storeAccount('Ana');
      const bea = await storeAccount('Bea');
      const { newEvents } = onAClock();
      const anas = await newEvents.createOnce(ana, checked(), 'Ana', rules);

      expect(await newEvents.createOnce(bea, checked(), 'Ana', rules)).not.toEqual(anas);
      expect(await eventsOf(bea)).toHaveLength(1);
    });

    it('stores one event for two calls at once', async () => {
      const ana = await storeAccount('Ana');
      const { newEvents } = onAClock();

      const [one, other] = await Promise.all([
        newEvents.createOnce(ana, checked(), 'Ana', rules),
        newEvents.createOnce(ana, checked(), 'Ana', rules),
      ]);

      expect(other).toEqual(one);
      expect(await eventsOf(ana)).toHaveLength(1);
      expect(await emailsOf(ana)).toHaveLength(2);
    });

    it('stores nothing once the account created 10 events in the last hour, whatever created them, and answers when the first leaves the hour', async () => {
      const ana = await storeAccount('Ana');
      const { clock, newEvents } = onAClock();
      const firstAt = clock.now();
      await newEvents.create(
        ana,
        { managementToken: newCapabilityToken() },
        checked({ title: 'Evento 1' }),
        'Ana',
      );
      for (let number = 2; number <= 10; number += 1) {
        clock.advance(minute);
        await newEvents.createOnce(
          ana,
          checked({ title: `Evento ${String(number)}` }),
          'Ana',
          rules,
        );
      }
      clock.advance(minute);

      const refused = await newEvents.createOnce(
        ana,
        checked({ title: 'Evento 11' }),
        'Ana',
        rules,
      );

      expect(refused).toEqual({ retryAt: new Date(firstAt.getTime() + 60 * minute) });
      expect(await eventsOf(ana)).toHaveLength(10);
      expect(await emailsOf(ana)).toHaveLength(20);
    });

    it('stores the next event once the first of the 10 has left the hour, and still answers the same event within the hour', async () => {
      const ana = await storeAccount('Ana');
      const { clock, newEvents } = onAClock();
      const tenth = { title: 'Evento 10' };
      for (let number = 1; number <= 10; number += 1) {
        await newEvents.createOnce(
          ana,
          checked({ title: `Evento ${String(number)}` }),
          'Ana',
          rules,
        );
        if (number < 10) clock.advance(5 * minute);
      }
      const lastLinks = (await eventsOf(ana)).find(({ title }) => title === tenth.title);
      clock.advance(minute);

      expect(await newEvents.createOnce(ana, checked(tenth), 'Ana', rules)).toEqual({
        links: { participationId: lastLinks?.publicId, resultsId: lastLinks?.resultsId },
        organizerName: 'Ana',
      });
      clock.advance(60 * minute - 46 * minute - 1);
      expect(
        await newEvents.createOnce(ana, checked({ title: 'Evento 11' }), 'Ana', rules),
      ).toHaveProperty('retryAt');
      clock.advance(1);
      expect(
        await newEvents.createOnce(ana, checked({ title: 'Evento 11' }), 'Ana', rules),
      ).toHaveProperty('links');
      expect(await eventsOf(ana)).toHaveLength(11);
    });
  });

  describe('the name of the account', () => {
    const rules = { sameWithinMs: 0, atMost: { count: 10, withinMs: 60_000 } };

    const checked = () => {
      const validation = validateNewEvent(cena, morning);
      if (!validation.ok) throw new Error('The event of the test breaks a rule');
      return validation.event;
    };

    it('is the first an assistant gives, of two calls at once too, and each answers the one kept', async () => {
      const ana = await storeAccount();
      const newEvents = createNewEvents(db, () => morning);

      const before = await newEvents.accountName(ana);
      const stored = await Promise.all(
        ['Ana', 'Bea'].map((name) => newEvents.createOnce(ana, checked(), name, rules)),
      );

      const kept = await newEvents.accountName(ana);
      expect(before).toBe('');
      expect(['Ana', 'Bea']).toContain(kept);
      expect(stored).toMatchObject([{ organizerName: kept }, { organizerName: kept }]);
    });

    it('is not changed by an event checked while the account had none, from the web or an assistant', async () => {
      const ana = await storeAccount('Ana María');
      const newEvents = createNewEvents(db, () => morning);

      await newEvents.create(ana, { managementToken: newCapabilityToken() }, checked(), 'Ana');
      const once = await newEvents.createOnce(ana, checked(), 'Ana', rules);

      expect(once).toMatchObject({ organizerName: 'Ana María' });
      expect(await accountOf(ana)).toEqual({ name: 'Ana María', updatedAt: lastUpdate });
    });
  });

  describe('when a step of the transaction fails', () => {
    const valid: NewEvent = {
      title: 'Cena de verano',
      note: null,
      timeZone: 'Europe/Madrid',
      deadline: '2026-07-01',
      closesAt: closingInstant('2026-07-01', 'Europe/Madrid'),
      voterIdentity: 'named',
      options: [{ dates: { kind: 'single', date: '2026-07-06' }, time: null }],
    };

    it('stores no event, queues no email and leaves the account unnamed when its options cannot be stored', async () => {
      const ana = await storeAccount();
      // Past the domain, an option the database refuses: a time range that ends first.
      const broken: NewEvent = {
        ...valid,
        options: [
          ...valid.options,
          {
            dates: { kind: 'single', date: '2026-07-10' },
            time: { kind: 'range', start: '22:00', end: '20:00' },
          },
        ],
      };

      await expect(
        createNewEvents(db, () => morning).create(
          ana,
          { managementToken: newCapabilityToken() },
          broken,
          'Ana',
        ),
      ).rejects.toThrow();

      expect(await eventsOf(ana)).toEqual([]);
      expect(await optionsOf(ana)).toEqual([]);
      expect(await nameOf(ana)).toBe('');
      expect(
        await db
          .select()
          .from(notifications)
          .where(eq(notifications.recipient, `${ana}@example.com`)),
      ).toEqual([]);
    });

    it('stores nothing for an account that no longer exists, from the web or an assistant', async () => {
      const gone = randomUUID();
      const newEvents = createNewEvents(db, () => morning);
      const noAccount = 'The account of the session no longer exists';

      await expect(
        newEvents.create(gone, { managementToken: newCapabilityToken() }, valid, 'Ana'),
      ).rejects.toThrow(noAccount);
      await expect(
        newEvents.createOnce(gone, valid, 'Ana', {
          sameWithinMs: 600_000,
          atMost: { count: 10, withinMs: 3_600_000 },
        }),
      ).rejects.toThrow(noAccount);

      expect(await eventsOf(gone)).toEqual([]);
    });
  });
});
