import { randomBytes, randomUUID } from 'node:crypto';
import type { ManagedEvent } from '@qando/contracts/management';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { events, eventVoters, participations, voterLists } from '../../db/schema.js';
import { seedEvent } from '../../seed/seed-event.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import {
  testDependencies,
  testFingerprintOf,
  testSessionCookie,
  testTrustedOrigin,
  testVoterTokens,
} from '../../test/test-dependencies.js';
import { waitingInTheDatabase } from '../../test/waiting-in-the-database.js';
import { createParticipations } from '../participations/participations-repository.js';
import { createVoterLists } from '../voter-lists/voter-lists-repository.js';
import { createManagedEvents } from './managed-events-repository.js';

describe('who votes in an event, against PostgreSQL', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;
  let ownerId: string;
  let family: string;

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

  interface Cena {
    readonly publicId: string;
    readonly eventId: string;
    readonly optionIds: readonly string[];
  }

  async function newCena(): Promise<Cena> {
    const seeded = await seedEvent(db, {
      title: 'Cena de verano',
      options: ['2026-07-06', '2026-07-10'],
      deadline: '2026-07-01',
    });
    return { ...seeded, eventId: seeded.eventId! };
  }

  const savedList = async (name: string, ...people: string[]) => {
    const id = randomUUID();
    const list = { id, name, people: people.map((person) => ({ name: person })) };
    const { status } = await createVoterLists(db).save(ownerId, list);
    expect(status).toBe('saved');
    return id;
  };

  const savedPeople = async (listId: string) =>
    (await createVoterLists(db).of(ownerId))
      .find(({ id }) => id === listId)
      ?.people.map(({ name }) => name)
      .sort();

  let cena: Cena;

  beforeEach(async () => {
    await db.delete(voterLists);
    cena = await newCena();
    const [event] = await db
      .select({ ownerId: events.ownerId })
      .from(events)
      .where(eq(events.id, cena.eventId));
    ownerId = event!.ownerId;
    family = await savedList('Familia', 'Ana', 'Hugo', 'Luis');
  });

  const app = () =>
    createApp({
      ...testDependencies(),
      managedEvents: createManagedEvents(db, testFingerprintOf, testVoterTokens),
      participations: createParticipations(db, testFingerprintOf, testVoterTokens),
    });

  const signed = (sent: request.Test) =>
    sent.set('Cookie', `${testSessionCookie}=${ownerId}`).set('Origin', testTrustedOrigin);

  const managed = async (sent: request.Test): Promise<ManagedEvent> => {
    const response = await signed(sent);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body as ManagedEvent;
  };

  const read = ({ publicId } = cena) => managed(request(app()).get(`/api/events/${publicId}`));
  const peopleOf = async (event = cena) => (await read(event)).voterList?.people ?? [];
  const namesOf = async (event = cena) => (await peopleOf(event)).map(({ name }) => name);

  const choosing = (listId: string | null, replacesVoterIds: string[], { publicId } = cena) =>
    request(app()).put(`/api/events/${publicId}/voters`).send({ listId, replacesVoterIds });

  const choose = async (listId: string | null, event = cena) => {
    const there = await peopleOf(event);
    const ids = there.map(({ id }) => id);
    const chosen = await managed(choosing(listId, ids, event));
    return chosen.voterList?.people ?? [];
  };

  const changing = (add: string[], remove: string[] = []) =>
    request(app())
      .patch(`/api/events/${cena.publicId}/voters`)
      .send({ listId: family, add: add.map((name) => ({ name })), remove });

  const marking = (voterId: string, { publicId } = cena) =>
    request(app()).put(`/api/events/${publicId}/voters/${voterId}/link-sent`);

  const vote = (token = randomBytes(16).toString('base64url')) =>
    request(app())
      .post(`/api/public/events/${cena.publicId}/participations`)
      .set('X-Vote-Token', token)
      .send({
        name: 'Marta',
        votes: Object.fromEntries(cena.optionIds.map((optionId) => [optionId, 'available'])),
      });

  const codeIn = ({ body }: request.Response) => (body as { error?: { code: string } }).error?.code;

  /** What is asked while a vote is on its way: it holds the event until it is stored. */
  async function duringAVote(
    asked: () => request.Test,
    values: Partial<typeof participations.$inferInsert>,
  ): Promise<request.Response> {
    const { answer } = await db.transaction(async (tx) => {
      await tx.select().from(events).where(eq(events.id, cena.eventId)).for('share');
      const answer = signed(asked()).then((response) => response);
      await waitingInTheDatabase(pool, 1);
      await tx.insert(participations).values({ eventId: cena.eventId, name: 'Hugo', ...values });
      return { answer };
    });
    return answer;
  }

  it('the people of the chosen list vote, each with the link the organizer reads, and nobody else', async () => {
    const [ana] = await choose(family);

    const voted = await vote(ana!.token);
    const stranger = await vote();

    expect(voted.status).toBe(201);
    expect([stranger.status, codeIn(stranger)]).toEqual([403, 'NOT_ON_THE_LIST']);
    const event = await read();
    expect(event.voters).toBe(1);
    expect(event.voterList!.people.map(({ name, voted }) => [name, voted])).toEqual([
      ['Ana', true],
      ['Hugo', false],
      ['Luis', false],
    ]);
  });

  it('the event keeps its people once the saved list has others, or is deleted', async () => {
    const chosen = await choose(family);

    await createVoterLists(db).delete(ownerId, family);

    expect(await peopleOf()).toEqual(chosen);
    await managed(changing(['Eva']));
    expect(await namesOf()).toEqual(['Ana', 'Eva', 'Hugo', 'Luis']);
    expect(await savedPeople(family)).toBeUndefined();
  });

  it('with another list, whoever is in both votes with the same link, and the others’ stop working', async () => {
    const [ana, hugo] = await choose(family);
    await managed(marking(hugo!.id));

    const chosen = await choose(await savedList('Pádel', 'HUGO', 'Eva'));

    expect(chosen.map(({ name }) => name)).toEqual(['Eva', 'HUGO']);
    expect(chosen[1]).toEqual({ ...hugo, name: 'HUGO', linkSent: true });
    expect(codeIn(await vote(ana!.token))).toBe('NOT_ON_THE_LIST');
    expect((await vote(hugo!.token)).status).toBe(201);
  });

  it('without a list, anybody votes again and nobody is left of it', async () => {
    await choose(family);

    expect(await choose(null)).toEqual([]);

    expect((await read()).voterList).toBeUndefined();
    expect(await db.$count(eventVoters, eq(eventVoters.eventId, cena.eventId))).toBe(0);
    expect((await vote()).status).toBe(201);
  });

  it('a list where nobody is left is still the event’s: nobody votes until somebody joins it', async () => {
    await choose(family);
    await db.delete(eventVoters).where(eq(eventVoters.eventId, cena.eventId));

    expect((await read()).voterList).toEqual({ id: family, name: 'Familia', people: [] });
    expect(codeIn(await vote())).toBe('NOT_ON_THE_LIST');

    await managed(changing(['Eva']));
    const [eva] = await peopleOf();
    expect((await vote(eva!.token)).status).toBe(201);
  });

  it('a link stays sent after another is, and after the dates change', async () => {
    const [ana, hugo] = await choose(family);

    await managed(marking(ana!.id));
    await managed(marking(hugo!.id));
    await managed(
      request(app())
        .put(`/api/events/${cena.publicId}/options`)
        .send({
          options: [{ dates: { kind: 'single', date: '2026-07-11' }, time: null }],
          replacesOptionIds: cena.optionIds,
        }),
    );

    expect((await peopleOf()).map(({ name, linkSent }) => [name, linkSent])).toEqual([
      ['Ana', true],
      ['Hugo', true],
      ['Luis', false],
    ]);
  });

  it('what changes in one event leaves the others alone, those with the same list too', async () => {
    const other = await newCena();
    await db.update(events).set({ ownerId }).where(eq(events.id, other.eventId));
    const here = await choose(family);
    const there = await choose(family, other);

    await managed(marking(here[0]!.id, other));
    expect(await peopleOf()).toEqual(here);
    await managed(changing(['Eva'], [here[0]!.id, there[1]!.id]));
    await choose(null);

    expect(await peopleOf(other)).toEqual(there);
  });

  it('a choice waits for a vote on its way, and is then refused with 409 VOTES_EXIST', async () => {
    const refused = await duringAVote(() => choosing(family, []), { editTokenHash: randomUUID() });

    expect([refused.status, codeIn(refused)]).toEqual([409, 'VOTES_EXIST']);
    expect((await read()).voterList).toBeUndefined();
  });

  it('a vote sent with the choice is stored before it, or refused after it', async () => {
    const [voted, chosen] = await Promise.all([vote(), signed(choosing(family, []))]);

    const stored = await read();
    if (voted.status === 201) {
      expect(codeIn(chosen)).toBe('VOTES_EXIST');
      expect([stored.voters, stored.voterList]).toEqual([1, undefined]);
    } else {
      expect([codeIn(voted), chosen.status]).toEqual(['NOT_ON_THE_LIST', 200]);
      expect([stored.voters, stored.voterList!.people.length]).toEqual([0, 3]);
    }
  });

  it('only one of two choices sent at once from the same page is made', async () => {
    const padel = await savedList('Pádel', 'Eva');

    const sent = await Promise.all([signed(choosing(family, [])), signed(choosing(padel, []))]);

    expect(sent.map(codeIn).sort()).toEqual(['VOTERS_CHANGED', undefined]);
    const chosen = sent.find(({ status }) => status === 200)!.body as ManagedEvent;
    expect((await read()).voterList).toEqual(chosen.voterList);
  });

  it('two devices that add somebody at once both count, and whoever both add is there once', async () => {
    await choose(family);

    await Promise.all([
      managed(changing(['Eva', 'Marta'])),
      managed(changing(['eva', 'Nuria'])),
      managed(changing(['Óscar'])),
    ]);

    const names = (await namesOf()).map((name) => name.toLowerCase());
    expect(names).toEqual(['ana', 'eva', 'hugo', 'luis', 'marta', 'nuria', 'óscar']);
    expect((await savedPeople(family))!.map((name) => name.toLowerCase()).sort()).toEqual(names);
  });

  it('taking somebody out waits for their vote on its way, and is then refused', async () => {
    const [, hugo] = await choose(family);

    const refused = await duringAVote(() => changing(['Eva'], [hugo!.id]), { voterId: hugo!.id });

    expect([refused.status, codeIn(refused)]).toEqual([409, 'VOTER_HAS_VOTED']);
    expect(await namesOf()).toEqual(['Ana', 'Hugo', 'Luis']);
    expect(await savedPeople(family)).toEqual(['Ana', 'Hugo', 'Luis']);
  });

  it('whoever joins while the saved list is being saved joins both', async () => {
    await choose(family);
    const [saved] = await createVoterLists(db).of(ownerId);

    const { added } = await db.transaction(async (tx) => {
      const renamed = { ...saved!, name: 'Los míos' };
      await createVoterLists(tx).save(ownerId, renamed, saved!.version);
      const added = managed(changing(['Eva']));
      await waitingInTheDatabase(pool, 1);
      return { added };
    });

    expect((await added).voterList!.people.map(({ name }) => name)).toContain('Eva');
    expect(await savedPeople(family)).toEqual(['Ana', 'Eva', 'Hugo', 'Luis']);
  });

  it('a list of three hundred comes whole, and is replaced by another', async () => {
    const crowd = Array.from({ length: 300 }, (_, index) => `Persona ${index}`);

    await choose(await savedList('Club', ...crowd));
    expect(await namesOf()).toEqual(crowd);

    await choose(family);
    expect(await namesOf()).toEqual(['Ana', 'Hugo', 'Luis']);
  });
});
