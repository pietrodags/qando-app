import type { ManagedEvent } from '@qando/contracts/management';
import type { MyVote } from '@qando/contracts/public-events';
import type { Results } from '@qando/contracts/results';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken, newCapabilityToken } from '../../capability-token.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { events, participations, users } from '../../db/schema.js';
import { seedEvent, type EventSeed } from '../../seed/seed-event.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import {
  testDependencies,
  testFingerprintOf,
  testVoterTokens,
  testSessionCookie,
  testTrustedOrigin,
} from '../../test/test-dependencies.js';
import { waitingInTheDatabase } from '../../test/waiting-in-the-database.js';
import { createParticipations } from '../participations/participations-repository.js';
import { createEventResults } from '../results/results-repository.js';
import { createManagedEvents } from './managed-events-repository.js';

const beforeDeadline = new Date('2026-06-15T08:00:00Z');

const cena: EventSeed = {
  title: 'Cena de verano',
  options: ['2026-07-06', '2026-07-10'],
  deadline: '2026-07-01',
  organizer: { name: 'Ana', email: 'ana@example.com' },
  votes: [{ name: 'Luis', states: ['available', 'preferred'] }],
};

type Seeded = Awaited<ReturnType<typeof seedEvent>>;
type State = 'available' | 'preferred' | 'unavailable';

describe('PUT /api/events/:id/vote against PostgreSQL', () => {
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

  const app = () =>
    createApp({
      ...testDependencies(),
      managedEvents: createManagedEvents(db, testFingerprintOf, testVoterTokens),
      participations: createParticipations(db, testFingerprintOf, testVoterTokens),
      results: createEventResults(db, testFingerprintOf),
      now: () => beforeDeadline,
    });

  const answers = ({ optionIds }: Seeded, states: readonly State[]) =>
    Object.fromEntries(optionIds.map((id, index) => [id, states[index]!]));

  const vote = (seeded: Seeded, states: readonly State[], heldToken?: string) => {
    const sent = request(app())
      .put(`/api/events/${seeded.publicId}/vote`)
      .set('X-Management-Token', seeded.managementToken);
    if (heldToken !== undefined) sent.set('X-Vote-Token', heldToken);
    return sent.send({ votes: answers(seeded, states) });
  };

  const voteFromLink = async (seeded: Seeded, name: string | null, states: readonly State[]) => {
    const token = newCapabilityToken();
    const response = await request(app())
      .post(`/api/public/events/${seeded.publicId}/participations`)
      .set('X-Vote-Token', token)
      .send({ ...(name !== null && { name }), votes: answers(seeded, states) });
    expect(response.status).toBe(201);
    return token;
  };

  const voteHeldBy = async (seeded: Seeded, token: string) =>
    (
      await request(app())
        .get(`/api/public/events/${seeded.publicId}/participations/mine`)
        .set('X-Vote-Token', token)
    ).body as MyVote;

  const managedIn = (response: { body: unknown }) => response.body as ManagedEvent;

  const votersOf = async ({ eventId }: Seeded) =>
    (
      await db
        .select({ name: participations.name })
        .from(participations)
        .where(eq(participations.eventId, eventId!))
        .orderBy(participations.createdAt)
    ).map(({ name }) => name);

  it('stores one vote under the account’s name, which the results show with the others', async () => {
    const seeded = await seedEvent(db, cena);

    const first = await vote(seeded, ['preferred', 'available']);
    const second = await vote(seeded, ['unavailable', 'available']);

    expect(first.status).toBe(200);
    expect(managedIn(first)).toMatchObject({
      voters: 2,
      organizerVote: answers(seeded, ['preferred', 'available']),
    });
    expect(managedIn(second)).toMatchObject({
      voters: 2,
      organizerVote: answers(seeded, ['unavailable', 'available']),
    });
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana']);
    const results = await request(app()).get(`/api/results/${seeded.resultsId}`);
    expect(results.status).toBe(200);
    expect(JSON.stringify(results.body as Results)).toContain('Ana');
  });

  it('is the same vote with the management link and with the session', async () => {
    const seeded = await seedEvent(db, cena);
    await vote(seeded, ['preferred', 'available']);
    const [owner] = await db
      .select({ ownerId: events.ownerId })
      .from(events)
      .where(eq(events.id, seeded.eventId!));

    const response = await request(app())
      .put(`/api/events/${seeded.publicId}/vote`)
      .set('Cookie', `${testSessionCookie}=${owner!.ownerId}`)
      .set('Origin', testTrustedOrigin)
      .send({ votes: answers(seeded, ['available', 'preferred']) });

    expect(response.status).toBe(200);
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana']);
  });

  it('carries no name in an anonymous event', async () => {
    const seeded = await seedEvent(db, { ...cena, voterIdentity: 'anonymous', votes: [] });

    const response = await vote(seeded, ['preferred', 'available']);

    expect(response.status).toBe(200);
    expect(managedIn(response).voters).toBe(1);
    expect(await votersOf(seeded)).toEqual([null]);
  });

  it('stores one vote when two are sent at once', async () => {
    const seeded = await seedEvent(db, cena);

    const both = await Promise.all([
      vote(seeded, ['preferred', 'available']),
      vote(seeded, ['available', 'preferred']),
    ]);

    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana']);
  });

  it('is stored, with the new name, when the event goes to another account meanwhile', async () => {
    const seeded = await seedEvent(db, cena);
    const [joined] = await db
      .insert(users)
      .values({ id: newCapabilityToken(), name: 'Ana Ruiz', email: 'ana.ruiz@example.com' })
      .returning();
    const joining = await pool.connect();
    await joining.query('BEGIN');
    await joining.query('UPDATE events SET owner_id = $1, organizer_email = $2 WHERE id = $3', [
      joined!.id,
      joined!.email,
      seeded.eventId,
    ]);

    const sent = vote(seeded, ['preferred', 'available']).then((response) => response);
    await waitingInTheDatabase(pool, 1);
    await joining.query('COMMIT');
    joining.release();

    expect((await sent).status).toBe(200);
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana Ruiz']);
  });

  it('takes the vote the organizer had cast from the link, which its token goes on reading', async () => {
    const seeded = await seedEvent(db, cena);
    const held = await voteFromLink(seeded, 'ana', ['unavailable', 'available']);

    const response = await vote(seeded, ['preferred', 'available'], held);

    expect(managedIn(response).voters).toBe(2);
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana']);
    expect(await voteHeldBy(seeded, held)).toEqual({
      name: 'Ana',
      votes: answers(seeded, ['preferred', 'available']),
      byOrganizer: true,
    });
  });

  it('leaves alone the vote of a token with a name that is not the organizer’s', async () => {
    const seeded = await seedEvent(db, cena);
    const held = await voteFromLink(seeded, 'Laura', ['unavailable', 'available']);

    const response = await vote(seeded, ['preferred', 'available'], held);

    expect(managedIn(response).voters).toBe(3);
    expect(await voteHeldBy(seeded, held)).toEqual({
      name: 'Laura',
      votes: answers(seeded, ['unavailable', 'available']),
    });
  });

  it('leaves alone the vote of a token in an anonymous event, where it may be anybody’s', async () => {
    const seeded = await seedEvent(db, { ...cena, voterIdentity: 'anonymous', votes: [] });
    const held = await voteFromLink(seeded, null, ['unavailable', 'available']);

    const response = await vote(seeded, ['preferred', 'available'], held);

    expect(managedIn(response).voters).toBe(2);
    expect(await voteHeldBy(seeded, held)).toEqual({
      votes: answers(seeded, ['unavailable', 'available']),
    });
  });

  it('leaves alone the vote of a token once the organizer has a vote of their own', async () => {
    const seeded = await seedEvent(db, cena);
    await vote(seeded, ['preferred', 'available']);
    const held = await voteFromLink(seeded, 'Ana', ['unavailable', 'available']);

    await vote(seeded, ['available', 'available'], held);

    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana', 'Ana']);
    expect(await voteHeldBy(seeded, held)).toEqual({
      name: 'Ana',
      votes: answers(seeded, ['unavailable', 'available']),
    });
  });

  it('leaves alone the vote of a token of another event', async () => {
    const [seeded, other] = [await seedEvent(db, cena), await seedEvent(db, cena)];
    const held = await voteFromLink(other, 'Ana', ['unavailable', 'available']);

    const response = await vote(seeded, ['preferred', 'available'], held);

    expect(response.status).toBe(200);
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana']);
    expect((await voteHeldBy(other, held)).votes).toEqual(
      answers(other, ['unavailable', 'available']),
    );
  });

  describe('in an event that asks for the email', () => {
    const verified: EventSeed = { ...cena, voterIdentity: 'verified', votes: [] };

    const castWithEmail = (seeded: Seeded, email: string, name: string) =>
      createParticipations(db, testFingerprintOf, testVoterTokens).transaction(async (ballot) => {
        const lookup = await ballot.event(seeded.publicId);
        if (lookup.status !== 'found') throw new Error('No such event');
        const { id } = lookup.event;
        const cast = { name, votes: answers(seeded, ['unavailable', 'available']) };
        const token = newCapabilityToken();
        const tokenHash = hashCapabilityToken(token);
        const emailFingerprint = testFingerprintOf(id, email);
        await ballot.add(id, { tokenHash, emailFingerprint }, cast);
        return token;
      });

    it('is the vote the account’s email had, shown before it is changed', async () => {
      const seeded = await seedEvent(db, verified);
      await castWithEmail(seeded, 'ana@example.com', 'Anita');

      const before = await request(app())
        .get(`/api/events/${seeded.publicId}`)
        .set('X-Management-Token', seeded.managementToken);
      await vote(seeded, ['preferred', 'available']);

      expect(managedIn(before).organizerVote).toEqual(
        answers(seeded, ['unavailable', 'available']),
      );
      expect(await votersOf(seeded)).toEqual(['Ana']);
    });

    it('leaves alone the vote of an email somebody else confirmed, though its token is sent', async () => {
      const seeded = await seedEvent(db, verified);
      const held = await castWithEmail(seeded, 'eva@example.com', 'Ana');

      const response = await vote(seeded, ['preferred', 'available'], held);

      expect(managedIn(response).voters).toBe(2);
      expect(await votersOf(seeded)).toEqual(['Ana', 'Ana']);
    });

    it.each([
      ['the organizer’s, cast with its code', 'ana@example.com', { byOrganizer: true }],
      ['of anybody else', 'eva@example.com', {}],
    ])('says to its token whose it is: %s', async (_whose, email, mark) => {
      const seeded = await seedEvent(db, verified);
      const token = await castWithEmail(seeded, email, 'Ana');
      await createParticipations(db, testFingerprintOf, testVoterTokens).transaction((ballot) =>
        ballot.confirmEmail(
          seeded.eventId!,
          hashCapabilityToken(token),
          testFingerprintOf(seeded.eventId!, email),
        ),
      );

      expect(await voteHeldBy(seeded, token)).toEqual({
        name: 'Ana',
        votes: answers(seeded, ['unavailable', 'available']),
        ...mark,
      });
    });

    it('is found by the account’s email afterwards, as any voter’s', async () => {
      const seeded = await seedEvent(db, verified);
      await vote(seeded, ['preferred', 'available']);

      const found = await createParticipations(db, testFingerprintOf, testVoterTokens).transaction(
        (ballot) =>
          ballot.participationOf(
            seeded.eventId!,
            testFingerprintOf(seeded.eventId!, 'ana@example.com'),
          ),
      );

      expect(found?.vote).toEqual({
        name: 'Ana',
        votes: answers(seeded, ['preferred', 'available']),
      });
    });

    it('stays the organizer’s once the account has another email', async () => {
      const seeded = await seedEvent(db, {
        ...verified,
        organizer: { name: 'Eva', email: 'eva@example.com' },
      });
      await vote(seeded, ['preferred', 'available']);
      await db
        .update(users)
        .set({ email: 'eva@new.example' })
        .where(eq(users.email, 'eva@example.com'));
      await db
        .update(events)
        .set({ organizerEmail: 'eva@new.example' })
        .where(eq(events.id, seeded.eventId!));

      const response = await vote(seeded, ['available', 'preferred']);

      expect(managedIn(response).voters).toBe(1);
    });
  });

  it('goes with the options it answered, and can be cast again on the new ones', async () => {
    const seeded = await seedEvent(db, { ...cena, votes: [] });
    await vote(seeded, ['preferred', 'available']);

    const replaced = await request(app())
      .put(`/api/events/${seeded.publicId}/options`)
      .set('X-Management-Token', seeded.managementToken)
      .send({
        options: [{ dates: { kind: 'single', date: '2026-07-11' }, time: null }],
        replacesOptionIds: seeded.optionIds,
        deletesVote: true,
      });

    expect(managedIn(replaced)).toMatchObject({ voters: 0, organizerVote: null });
    expect(await votersOf(seeded)).toEqual([]);
    const optionIds = managedIn(replaced).options.map(({ id }) => id);
    const again = await vote({ ...seeded, optionIds }, ['preferred']);
    expect(managedIn(again).voters).toBe(1);
  });

  it('never deletes the vote of somebody else with the options', async () => {
    const seeded = await seedEvent(db, cena);
    await vote(seeded, ['preferred', 'available']);

    const refused = await request(app())
      .put(`/api/events/${seeded.publicId}/options`)
      .set('X-Management-Token', seeded.managementToken)
      .send({
        options: [{ dates: { kind: 'single', date: '2026-07-11' }, time: null }],
        replacesOptionIds: seeded.optionIds,
        deletesVote: true,
      });

    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: { code: 'VOTES_EXIST' } });
    expect(await votersOf(seeded)).toEqual(['Luis', 'Ana']);
  });
});
