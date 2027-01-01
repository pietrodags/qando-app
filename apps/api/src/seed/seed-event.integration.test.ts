import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createDatabase, type Database } from '../db/database.js';
import { runMigrations } from '../db/migrate.js';
import { events, notifications, users } from '../db/schema.js';
import { createParticipations } from '../modules/participations/participations-repository.js';
import { createPublicEvents } from '../modules/public-events/public-events-repository.js';
import { createFreshDatabase, type FreshDatabase } from '../test/fresh-database.js';
import { storeVoters } from '../test/stored-voters.js';
import { testDependencies, testFingerprintOf, testVoterTokens } from '../test/test-dependencies.js';
import { demoEvents } from './demo-events.js';
import { seedEvent, type EventSeed } from './seed-event.js';
import { storedRows } from './stored-rows.js';
import { storedVotes } from './stored-votes.js';

const beforeDeadline = new Date('2026-06-15T08:00:00Z');

const cena: EventSeed = {
  title: 'Cena de verano',
  note: 'En el sitio de siempre',
  deadline: '2026-07-01',
  options: [
    '2026-07-06',
    { date: '2026-07-10', endDate: '2026-07-12' },
    { date: '2026-07-11', startTime: '09:00', endTime: '13:30' },
  ],
};

describe('seedEvent against PostgreSQL', () => {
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

  const api = (now = beforeDeadline) =>
    request(
      createApp({
        ...testDependencies(),
        publicEvents: createPublicEvents(db),
        participations: createParticipations(db, testFingerprintOf, testVoterTokens),
        now: () => now,
      }),
    );

  it('stores an event that asks its voters for an email', async () => {
    const { eventId } = await seedEvent(db, {
      title: 'Cena de verano',
      options: ['2026-07-06', '2026-07-10'],
      deadline: '2026-07-01',
      voterIdentity: 'verified',
    });

    const stored = await db.query.events.findFirst({ where: eq(events.id, eventId!) });
    expect(stored).toMatchObject({ voterIdentity: 'verified' });
  });

  it('stores an open event that the participation link opens', async () => {
    const seeded = await seedEvent(db, cena);

    const response = await api().get(`/api/public/events/${seeded.publicId}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      title: 'Cena de verano',
      organizerName: 'Ana',
      note: 'En el sitio de siempre',
      deadline: '2026-07-01',
      timeZone: 'Europe/Madrid',
      voterIdentity: 'named',
      state: 'open',
      options: [
        {
          id: seeded.optionIds[0],
          dates: { kind: 'single', date: '2026-07-06' },
          time: null,
        },
        {
          id: seeded.optionIds[1],
          dates: { kind: 'range', start: '2026-07-10', end: '2026-07-12' },
          time: null,
        },
        {
          id: seeded.optionIds[2],
          dates: { kind: 'single', date: '2026-07-11' },
          time: { kind: 'range', start: '09:00', end: '13:30' },
        },
      ],
      confirmedOption: null,
    });
  });

  it('gives every event its own links, each 128 random bits', async () => {
    const first = await seedEvent(db, cena);
    const second = await seedEvent(db, cena);

    const links = [first, second].flatMap((seeded) => [
      seeded.publicId,
      seeded.resultsId,
      seeded.managementToken,
    ]);
    expect(new Set(links).size).toBe(6);
    for (const link of links) expect(link).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('closes voting at the end of the deadline in the event time zone', async () => {
    const seeded = await seedEvent(db, { ...cena, timeZone: 'America/New_York' });

    // 1 July ends at 04:00 UTC in New York (UTC-4 in summer).
    const lastMoment = await api(new Date('2026-07-02T03:59:59.998Z')).get(
      `/api/public/events/${seeded.publicId}`,
    );
    const closed = await api(new Date('2026-07-02T03:59:59.999Z')).get(
      `/api/public/events/${seeded.publicId}`,
    );

    expect(lastMoment.body).toMatchObject({ timeZone: 'America/New_York', state: 'open' });
    expect(closed.body).toMatchObject({ state: 'closed' });
  });

  it('stores the votes, each opened by its own edit link', async () => {
    const seeded = await seedEvent(db, {
      ...cena,
      votes: [
        { name: 'Luis', states: ['available', 'preferred', 'unavailable'] },
        { name: 'Marta', states: ['unavailable', 'available', 'available'] },
      ],
    });

    const luis = await api()
      .get(`/api/public/events/${seeded.publicId}/participations/mine`)
      .set('X-Vote-Token', seeded.votes[0]!.token);
    expect(seeded.votes.map(({ name }) => name)).toEqual(['Luis', 'Marta']);
    const marta = await api()
      .get(`/api/public/events/${seeded.publicId}/participations/mine`)
      .set('X-Vote-Token', seeded.votes[1]!.token);

    expect(luis.status).toBe(200);
    expect(luis.body).toEqual({
      name: 'Luis',
      votes: {
        [seeded.optionIds[0]!]: 'available',
        [seeded.optionIds[1]!]: 'preferred',
        [seeded.optionIds[2]!]: 'unavailable',
      },
    });
    expect(marta.body).toMatchObject({ name: 'Marta' });
  });

  it('stores an anonymous event and its votes without names', async () => {
    const seeded = await seedEvent(db, {
      ...cena,
      voterIdentity: 'anonymous',
      votes: [{ states: ['available', 'available', 'preferred'] }],
    });

    const event = await api().get(`/api/public/events/${seeded.publicId}`);
    const vote = await api()
      .get(`/api/public/events/${seeded.publicId}/participations/mine`)
      .set('X-Vote-Token', seeded.votes[0]!.token);

    expect(event.body).toMatchObject({ voterIdentity: 'anonymous' });
    expect(vote.body).not.toHaveProperty('name');
  });

  it('stores an event whose organizer closed voting before the deadline', async () => {
    const seeded = await seedEvent(db, { ...cena, outcome: 'closed early' });

    const response = await api().get(`/api/public/events/${seeded.publicId}`);

    expect(response.body).toMatchObject({ state: 'closed' });
  });

  it('stores a confirmed event with the confirmed option', async () => {
    const seeded = await seedEvent(db, { ...cena, outcome: { confirmed: 1 } });

    const response = await api().get(`/api/public/events/${seeded.publicId}`);

    expect(response.body).toMatchObject({
      state: 'confirmed',
      confirmedOption: { id: seeded.optionIds[1] },
    });
  });

  it('gives every event the verified account of its organizer email, one account per email, with the last name given', async () => {
    const organizer = { name: 'Gema', email: ' Gema.Owner@Example.com ' };
    const first = await seedEvent(db, { ...cena, organizer });
    const second = await seedEvent(db, {
      ...cena,
      organizer: { name: 'Gema R.', email: 'gema.owner@example.com' },
    });

    const ownerOf = async (publicId: string) => {
      const [row] = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          verified: users.emailVerified,
        })
        .from(events)
        .innerJoin(users, eq(users.id, events.ownerId))
        .where(eq(events.publicId, publicId));
      return row;
    };
    const owner = await ownerOf(first.publicId);
    expect(owner).toMatchObject({
      email: 'gema.owner@example.com',
      name: 'Gema R.',
      verified: true,
    });
    expect((await ownerOf(second.publicId))?.id).toBe(owner?.id);
  });

  it('stores a cancelled event as what is left of it: its title behind its links', async () => {
    const seeded = await seedEvent(db, { ...cena, outcome: 'cancelled' });

    const response = await api().get(`/api/public/events/${seeded.publicId}`);

    expect(response.status).toBe(410);
    expect(response.body).toMatchObject({
      error: { code: 'EVENT_CANCELLED', title: 'Cena de verano' },
    });
  });

  it('stores every demo event, each read back in the state it shows', async () => {
    const expected = ['open', 'open', 'closed', 'confirmed'];
    const demos = demoEvents('2026-06-15');

    for (const [index, { seed }] of demos.entries()) {
      const seeded = await seedEvent(db, seed);
      const response = await api().get(`/api/public/events/${seeded.publicId}`);

      if (seed.outcome === 'cancelled') {
        expect(response.status, seed.title).toBe(410);
        continue;
      }
      expect(response.body, seed.title).toMatchObject({ state: expected[index] });
      for (const vote of seeded.votes) {
        const mine = await api()
          .get(`/api/public/events/${seeded.publicId}/participations/mine`)
          .set('X-Vote-Token', vote.token);
        expect(mine.status, seed.title).toBe(200);
      }
    }
  });

  it('stores nothing when a part of the event breaks a rule of the database', async () => {
    const broken = seedEvent(db, {
      ...cena,
      title: 'Dos preferidas',
      votes: [{ name: 'Luis', states: ['preferred', 'preferred', 'available'] }],
    });

    await expect(broken).rejects.toThrow();
    const stored = await pool.query("SELECT 1 FROM events WHERE title = 'Dos preferidas'");
    expect(stored.rowCount).toBe(0);
  });

  it('refuses a vote that does not answer every option, as the API would', async () => {
    const incomplete = seedEvent(db, {
      ...cena,
      votes: [{ name: 'Luis', states: ['available', 'preferred'] }],
    });

    await expect(incomplete).rejects.toThrow('must answer each of its options once');
  });

  it('refuses to confirm an option the event does not have', async () => {
    const unknown = seedEvent(db, { ...cena, outcome: { confirmed: 3 } });

    await expect(unknown).rejects.toThrow('has no option 3');
  });

  it('reads the votes back as they were stored', async () => {
    const seeded = await seedEvent(db, {
      ...cena,
      votes: [
        { name: 'Luis', states: ['available', 'preferred', 'unavailable'] },
        { name: 'Marta', states: ['unavailable', 'available', 'available'] },
      ],
    });

    const stored = await storedVotes(db, seeded.publicId);
    expect(stored).toHaveLength(2);
    expect(stored).toEqual(
      expect.arrayContaining([
        { name: 'Luis', states: ['available', 'preferred', 'unavailable'] },
        { name: 'Marta', states: ['unavailable', 'available', 'available'] },
      ]),
    );
  });

  it('reads the votes of anonymous events without a name', async () => {
    const seeded = await seedEvent(db, {
      ...cena,
      voterIdentity: 'anonymous',
      votes: [{ states: ['available', 'available', 'preferred'] }],
    });

    expect(await storedVotes(db, seeded.publicId)).toEqual([
      { states: ['available', 'available', 'preferred'] },
    ]);
  });

  it('reads no votes for an event nobody voted on, or for an unknown link', async () => {
    const seeded = await seedEvent(db, cena);

    expect(await storedVotes(db, seeded.publicId)).toEqual([]);
    expect(await storedVotes(db, 'no-such-link')).toEqual([]);
  });

  const emailsOf = (publicId: string) =>
    db
      .select({
        type: notifications.type,
        recipient: notifications.recipient,
        status: notifications.status,
        attempts: notifications.attempts,
        sent: notifications.sentAt,
        due: notifications.scheduledAt,
      })
      .from(notifications)
      .innerJoin(events, eq(events.id, notifications.eventId))
      .where(eq(events.publicId, publicId));

  it('queues "voting closed" for an open event, as creating it does, and no summary unless given', async () => {
    const seeded = await seedEvent(db, {
      ...cena,
      organizer: { name: 'Ana', email: 'ana@example.com' },
    });

    expect(await emailsOf(seeded.publicId)).toEqual([
      {
        type: 'voting_closed',
        recipient: 'ana@example.com',
        status: 'pending',
        attempts: 0,
        sent: null,
        // A minute after voting closes, at the end of 1 July in Madrid.
        due: new Date('2026-07-01T22:00:59.999Z'),
      },
    ]);
  });

  it.each([
    ['closed early', 'closed early'],
    ['confirmed', { confirmed: 1 }],
  ] as const)('queues no email for an event %s', async (_name, outcome) => {
    const seeded = await seedEvent(db, { ...cena, outcome });

    expect(await emailsOf(seeded.publicId)).toEqual([]);
  });

  it.each([
    ['sent', 1, true],
    ['failed', 5, false],
  ] as const)(
    'stores a %s summary to the organizer, as the outbox leaves it',
    async (status, attempts, sent) => {
      const seeded = await seedEvent(db, {
        ...cena,
        organizer: { name: 'Ana', email: 'ana@example.com' },
        emails: { summary: status },
      });

      const [stored] = (await emailsOf(seeded.publicId)).filter(({ type }) => type === 'summary');
      expect(stored).toMatchObject({ recipient: 'ana@example.com', status, attempts });
      expect(stored?.sent instanceof Date).toBe(sent);
    },
  );

  const createdAtOf = async (publicId: string) => {
    const [row] = await db
      .select({ createdAt: events.createdAt })
      .from(events)
      .where(eq(events.publicId, publicId));
    return row?.createdAt;
  };

  it('stamps the event with the time it was created at, and its summary as queued then', async () => {
    const createdAt = new Date('2026-06-14T08:00:00Z');

    const seeded = await seedEvent(db, { ...cena, createdAt, emails: { summary: 'sent' } });

    expect(await createdAtOf(seeded.publicId)).toEqual(createdAt);
    const [summary] = (await emailsOf(seeded.publicId)).filter(({ type }) => type === 'summary');
    expect(summary).toMatchObject({ due: createdAt, sent: createdAt });
  });

  it("stamps an event created at no given time with the database's time", async () => {
    const { rows } = await pool.query<{ now: Date }>('select now()');
    const before = rows[0]?.now.getTime() ?? Infinity;

    const seeded = await seedEvent(db, { ...cena, emails: { summary: 'failed' } });

    const createdAt = await createdAtOf(seeded.publicId);
    expect(createdAt?.getTime()).toBeGreaterThanOrEqual(before);
    const [summary] = (await emailsOf(seeded.publicId)).filter(({ type }) => type === 'summary');
    expect(summary?.due.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('counts the rows an event keeps, none once its row is deleted', async () => {
    const seeded = await seedEvent(db, {
      ...cena,
      organizer: { name: 'Ana', email: 'ana@example.com' },
      emails: { summary: 'sent' },
      votes: [
        { name: 'Luis', states: ['available', 'preferred', 'unavailable'] },
        { name: 'Marta', states: ['unavailable', 'available', 'available'] },
      ],
      outcome: { confirmed: 1 },
    });
    const other = await seedEvent(db, {
      ...cena,
      votes: [{ name: 'Eva', states: ['available', 'available', 'available'] }],
    });
    if (seeded.eventId === null || other.eventId === null)
      throw new Error('A stored event has its row');
    await storeVoters(db, seeded.eventId, ['Eva', 'Hugo']);

    expect(await storedRows(db, seeded.eventId)).toEqual({
      options: 3,
      participations: 2,
      votes: 6,
      confirmations: 1,
      emails: 1,
      emailProofs: 0,
      voters: 2,
    });
    await db.delete(events).where(eq(events.id, seeded.eventId));
    expect(await storedRows(db, seeded.eventId)).toEqual({
      options: 0,
      participations: 0,
      votes: 0,
      confirmations: 0,
      emails: 0,
      emailProofs: 0,
      voters: 0,
    });
    expect(await storedRows(db, other.eventId)).toEqual({
      options: 3,
      participations: 1,
      votes: 3,
      confirmations: 0,
      emails: 1,
      emailProofs: 0,
      voters: 0,
    });
  });

  it('gives a cancelled event no row', async () => {
    const seeded = await seedEvent(db, { ...cena, outcome: 'cancelled' });

    expect(seeded.eventId).toBeNull();
  });
});
