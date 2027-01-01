import type { VoteCast } from '@qando/contracts/public-events';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken, newCapabilityToken } from '../../capability-token.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { events, participations } from '../../db/schema.js';
import { seedEvent, type EventSeed } from '../../seed/seed-event.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import { storeVoters } from '../../test/stored-voters.js';
import {
  testDependencies,
  testFingerprintOf,
  testVoterTokens,
} from '../../test/test-dependencies.js';
import { waitingInTheDatabase } from '../../test/waiting-in-the-database.js';
import { createParticipations } from './participations-repository.js';

const cena: EventSeed = {
  title: 'Cena de verano',
  options: ['2026-07-06', '2026-07-10'],
  deadline: '2026-07-01',
  organizer: { name: 'Pietro', email: 'pietro@example.com' },
};

describe('voting in an event with a list of who votes, against PostgreSQL', () => {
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

  function at(publicId: string) {
    const app = createApp({
      ...testDependencies(),
      participations: createParticipations(db, testFingerprintOf, testVoterTokens),
    });
    const path = `/api/public/events/${publicId}/participations`;
    return {
      cast: (token: string, body: object) =>
        request(app).post(path).set('X-Vote-Token', token).send(body),
      read: (token: string) => request(app).get(`${path}/mine`).set('X-Vote-Token', token),
      edit: (token: string, body: object) =>
        request(app).put(`${path}/mine`).set('X-Vote-Token', token).send(body),
    };
  }

  async function storeListed(names = ['Ana', 'Hugo', 'Luis']) {
    const { publicId, eventId, optionIds } = await seedEvent(db, cena);
    const [ana, hugo] = await storeVoters(db, eventId!, names);
    const answers = (july6: string, july10: string) => ({
      [optionIds[0]!]: july6,
      [optionIds[1]!]: july10,
    });
    return { eventId: eventId!, ana: ana!, hugo: hugo!, answers, ...at(publicId) };
  }

  const storedVotes = async (eventId: string) =>
    (
      await db.query.participations.findMany({
        where: eq(participations.eventId, eventId),
        columns: { name: true, voterId: true, editTokenHash: true },
        with: { votes: { columns: { optionId: true, state: true } } },
      })
    ).map(({ votes, ...stored }) => ({
      ...stored,
      votes: Object.fromEntries(votes.map(({ optionId, state }) => [optionId, state])),
    }));

  const codeOf = (response: { body: unknown }) =>
    (response.body as { error: { code: string } }).error.code;

  it('stores a vote as of whoever the link is of, and nothing of its token', async () => {
    const { eventId, ana, hugo, answers, cast, read } = await storeListed();
    const votes = answers('available', 'preferred');

    expect((await read(hugo.token)).body).toEqual({ name: 'Hugo', votes: null });
    const response = await cast(hugo.token, { name: 'Ana', votes });

    expect(response.status).toBe(201);
    expect(await storedVotes(eventId)).toEqual([
      { name: 'Hugo', voterId: hugo.id, editTokenHash: null, votes },
    ]);
    expect((await read(hugo.token)).body).toEqual({ name: 'Hugo', votes });
    expect((await read(ana.token)).body).toEqual({ name: 'Ana', votes: null });
  });

  it('keeps one vote for a person whose devices send it at once', async () => {
    const { eventId, ana, answers, cast } = await storeListed();
    const body = { votes: answers('available', 'available') };

    const answered = await Promise.all([1, 2, 3].map(() => cast(ana.token, body)));

    expect(answered.map(({ status }) => status)).toEqual([201, 201, 201]);
    const told = answered.map((answer) => answer.body as VoteCast);
    expect(new Set(told.map(({ participationId }) => participationId)).size).toBe(1);
    expect(told.filter(({ repeated }) => !repeated)).toHaveLength(1);
    expect(await storedVotes(eventId)).toHaveLength(1);
  });

  it('replaces the answers of a vote sent again, under the same name', async () => {
    const { eventId, ana, answers, cast, edit } = await storeListed();
    await cast(ana.token, { votes: answers('available', 'available') });
    const votes = answers('unavailable', 'preferred');

    const response = await edit(ana.token, { name: 'Anita', votes });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Ana', votes });
    expect(await storedVotes(eventId)).toEqual([
      { name: 'Ana', voterId: ana.id, editTokenHash: null, votes },
    ]);
  });

  it('takes nothing from anybody else: a token of nobody, or of somebody of another event', async () => {
    const { eventId, answers, cast, read, edit } = await storeListed();
    const other = await storeListed();
    const body = { name: 'Ana', votes: answers('available', 'available') };

    for (const token of [newCapabilityToken(), other.ana.token]) {
      const refused = await cast(token, body);
      expect([refused.status, codeOf(refused)]).toEqual([403, 'NOT_ON_THE_LIST']);
      expect((await read(token)).status).toBe(403);
      expect((await edit(token, body)).status).toBe(403);
    }
    expect(await storedVotes(eventId)).toEqual([]);
  });

  it('votes for nobody when nobody is left on the list', async () => {
    const { publicId, eventId, optionIds } = await seedEvent(db, cena);
    await db.update(events).set({ voterListName: 'Familia' }).where(eq(events.id, eventId!));
    const votes = Object.fromEntries(optionIds.map((id) => [id, 'available']));

    const response = await at(publicId).cast(newCapabilityToken(), { name: 'Ana', votes });

    expect([response.status, codeOf(response)]).toEqual([403, 'NOT_ON_THE_LIST']);
  });

  it('goes on reaching the organizer’s own vote, on no list, with the token a browser holds', async () => {
    const { eventId, answers, cast, read, edit } = await storeListed();
    const token = newCapabilityToken();
    await db.insert(participations).values({
      eventId,
      name: 'Pietro',
      editTokenHash: hashCapabilityToken(token),
      byOrganizer: true,
    });
    const votes = answers('available', 'preferred');

    expect((await cast(token, { name: 'Pietro', votes })).body).toMatchObject({ repeated: true });
    expect((await edit(token, { name: 'Pietro', votes })).status).toBe(200);
    expect((await read(token)).body).toEqual({ name: 'Pietro', votes, byOrganizer: true });
  });

  it('refuses a vote that waited while the event was given its list', async () => {
    const { publicId, eventId, optionIds } = await seedEvent(db, cena);
    const votes = Object.fromEntries(optionIds.map((id) => [id, 'available']));

    const { sent } = await db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, eventId!)).for('update');
      const sent = at(publicId)
        .cast(newCapabilityToken(), { name: 'Eva', votes })
        .then((answer) => answer);
      await waitingInTheDatabase(pool, 1);
      await storeVoters(tx, eventId!, ['Ana']);
      return { sent };
    });

    const refused = await sent;
    expect([refused.status, codeOf(refused)]).toEqual([403, 'NOT_ON_THE_LIST']);
    expect(await storedVotes(eventId!)).toEqual([]);
  });
});
