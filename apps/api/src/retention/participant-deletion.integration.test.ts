import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashCapabilityToken } from '../capability-token.js';
import { createDatabase, type Database } from '../db/database.js';
import { runMigrations } from '../db/migrate.js';
import {
  cancelledEvents,
  emailProofs,
  events,
  eventVoters,
  participations,
  users,
} from '../db/schema.js';
import { seedEvent, type EventSeed } from '../seed/seed-event.js';
import { createParticipations } from '../modules/participations/participations-repository.js';
import { voterFingerprints } from '../modules/participations/voter-fingerprints.js';
import { createVoterLists } from '../modules/voter-lists/voter-lists-repository.js';
import { storedRows } from '../seed/stored-rows.js';
import { storedVotes } from '../seed/stored-votes.js';
import { createFreshDatabase, type FreshDatabase } from '../test/fresh-database.js';
import { storeVoters } from '../test/stored-voters.js';
import { testFingerprintOf, testVoterTokens } from '../test/test-dependencies.js';
import { waitingInTheDatabase } from '../test/waiting-in-the-database.js';
import { deleteParticipant, type VoterRequest } from './participant-deletion.js';

const anyDate: unknown = expect.any(Date);

const cena: EventSeed = {
  title: 'Cena de verano',
  options: ['2026-07-11', '2026-07-18'],
  deadline: '2026-06-30',
  votes: [
    { name: 'Luis', states: ['available', 'preferred'] },
    { name: 'Marta López', states: ['unavailable', 'available'] },
    { name: 'Pablo', states: ['available', 'available'] },
  ],
  outcome: { confirmed: 1 },
};

const cafe: EventSeed = {
  title: 'Café',
  options: ['2026-07-02'],
  deadline: '2026-07-01',
  voterIdentity: 'anonymous',
  votes: [{ states: ['available'] }, { states: ['unavailable'] }],
};

describe('deleting one participant from one event, against PostgreSQL', () => {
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

  beforeEach(async () => {
    await db.delete(events);
    await db.delete(cancelledEvents);
    await db.delete(users);
  });

  const byName = async (publicId: string) =>
    (await storedVotes(db, publicId)).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  const names = async (publicId: string) => (await byName(publicId)).map(({ name }) => name);

  const fingerprintOf = testFingerprintOf;
  const ask = (request: VoterRequest, confirmed: boolean) =>
    deleteParticipant(db, fingerprintOf, testVoterTokens, request, confirmed);
  const byLink = (publicId: string, token: string) => ({ publicId, token });
  const byEmail = (publicId: string, email: string, confirmed = true) =>
    ask({ publicId, email }, confirmed);

  describe('by the edit link', () => {
    it('says the vote it holds and deletes nothing without the confirmation', async () => {
      const seeded = await seedEvent(db, cena);
      const marta = seeded.votes[1]!;

      const deletion = await ask(byLink(seeded.publicId, marta.token), false);

      expect(deletion).toEqual({
        outcome: 'found',
        title: 'Cena de verano',
        vote: { name: 'Marta López', castAt: anyDate },
      });
      expect(await names(seeded.publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
    });

    it('deletes that vote with its answers, and nothing else of the event', async () => {
      const seeded = await seedEvent(db, cena);
      const marta = seeded.votes[1]!;

      const deletion = await ask(byLink(seeded.publicId, marta.token), true);

      expect(deletion).toEqual({
        outcome: 'deleted',
        title: 'Cena de verano',
        vote: { name: 'Marta López', castAt: anyDate },
      });
      expect(await byName(seeded.publicId)).toEqual([
        { name: 'Luis', states: ['available', 'preferred'] },
        { name: 'Pablo', states: ['available', 'available'] },
      ]);
      expect(await storedRows(db, seeded.eventId!)).toEqual({
        options: 2,
        participations: 2,
        votes: 4,
        confirmations: 1,
        emails: 0,
        emailProofs: 0,
        voters: 0,
      });
    });

    it('says when the vote was cast', async () => {
      const before = new Date();
      const seeded = await seedEvent(db, cena);
      const after = new Date();

      const deletion = await ask(byLink(seeded.publicId, seeded.votes[0]!.token), false);

      const castAt = deletion.outcome === 'found' ? deletion.vote?.castAt.getTime() : NaN;
      expect(castAt).toBeGreaterThanOrEqual(before.getTime() - 1000);
      expect(castAt).toBeLessThanOrEqual(after.getTime() + 1000);
    });

    it('deletes a vote of an anonymous event, which has no name', async () => {
      const seeded = await seedEvent(db, cafe);

      const deletion = await ask(byLink(seeded.publicId, seeded.votes[0]!.token), true);

      expect(deletion).toEqual({
        outcome: 'deleted',
        title: 'Café',
        vote: { name: null, castAt: anyDate },
      });
      expect(await storedVotes(db, seeded.publicId)).toEqual([{ states: ['unavailable'] }]);
    });

    it('finds no vote for a token of another event, nor for a vote already deleted', async () => {
      const seeded = await seedEvent(db, cena);
      const other = await seedEvent(db, { ...cena, title: 'Comida' });
      const marta = byLink(seeded.publicId, seeded.votes[1]!.token);
      await ask(marta, true);

      expect(await ask(byLink(seeded.publicId, other.votes[1]!.token), true)).toMatchObject({
        outcome: 'no vote',
        title: 'Cena de verano',
      });
      expect(await ask(marta, true)).toMatchObject({
        outcome: 'no vote',
        title: 'Cena de verano',
      });
      expect(await names(other.publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
    });
  });

  describe('by the name', () => {
    it('deletes the one vote of that name, whatever the case and the spaces', async () => {
      const seeded = await seedEvent(db, cena);

      const found = await ask({ publicId: seeded.publicId, name: '  marta   LÓPEZ ' }, false);
      const deleted = await ask({ publicId: seeded.publicId, name: '  marta   LÓPEZ ' }, true);

      expect(found).toEqual({
        outcome: 'found',
        title: 'Cena de verano',
        vote: { name: 'Marta López', castAt: anyDate },
      });
      expect(deleted).toEqual({
        outcome: 'deleted',
        title: 'Cena de verano',
        vote: { name: 'Marta López', castAt: anyDate },
      });
      expect(await names(seeded.publicId)).toEqual(['Luis', 'Pablo']);
    });

    it('needs the same letters and accents', async () => {
      const seeded = await seedEvent(db, cena);

      expect(await ask({ publicId: seeded.publicId, name: 'Marta Lopez' }, true)).toEqual({
        outcome: 'no vote',
        title: 'Cena de verano',
      });
      expect(await names(seeded.publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
    });

    it('deletes none when several votes have that name', async () => {
      const seeded = await seedEvent(db, {
        ...cena,
        votes: [
          { name: 'Marta', states: ['available', 'preferred'] },
          { name: 'Luis', states: ['available', 'available'] },
          { name: 'marta', states: ['unavailable', 'available'] },
        ],
      });

      expect(await ask({ publicId: seeded.publicId, name: 'Marta' }, true)).toEqual({
        outcome: 'several',
        title: 'Cena de verano',
        count: 2,
      });
      expect(await names(seeded.publicId)).toEqual(['Luis', 'marta', 'Marta']);
    });

    it('leaves the vote of its organizer, whom the email of their account names', async () => {
      const { publicId, eventId } = await seedEvent(db, { ...cena, votes: [] });
      await db.insert(participations).values({ eventId: eventId!, name: 'Ana', byOrganizer: true });

      expect(await ask({ publicId, name: 'Ana' }, true)).toEqual({
        outcome: 'only its organizer',
        title: 'Cena de verano',
      });
      expect(await db.$count(participations, eq(participations.eventId, eventId!))).toBe(1);
    });

    it('finds a voter beside an organizer who has voted under another name', async () => {
      const { publicId, eventId } = await seedEvent(db, cena);
      await db.insert(participations).values({ eventId: eventId!, name: 'Ana', byOrganizer: true });

      expect(await ask({ publicId, name: 'Luis' }, true)).toMatchObject({
        outcome: 'deleted',
        vote: { name: 'Luis' },
      });
      expect(await names(publicId)).toEqual(['Marta López', 'Pablo']);
      expect(await db.$count(participations, eq(participations.byOrganizer, true))).toBe(1);
    });

    it('identifies no vote of an anonymous event', async () => {
      const seeded = await seedEvent(db, cafe);

      expect(await ask({ publicId: seeded.publicId, name: 'Marta' }, true)).toEqual({
        outcome: 'anonymous',
        title: 'Café',
      });
      expect(await storedRows(db, seeded.eventId!)).toMatchObject({ participations: 2 });
    });
  });

  describe('in an event with a list of who votes', () => {
    async function seedListed() {
      const { publicId, eventId, optionIds } = await seedEvent(db, { ...cena, votes: [] });
      const [ana, hugo] = await storeVoters(db, eventId!, ['Ana', 'Hugo']);
      const votes = Object.fromEntries(optionIds.map((id) => [id, 'available' as const]));
      await createParticipations(db, fingerprintOf, testVoterTokens).transaction((ballot) =>
        ballot.add(eventId!, { voterId: ana!.id }, { name: 'Ana', votes }),
      );
      return { publicId, eventId: eventId!, ana: ana!, hugo: hugo! };
    }

    const listedIn = async (eventId: string) =>
      (await db.select().from(eventVoters).where(eq(eventVoters.eventId, eventId)))
        .map(({ name }) => name)
        .sort();

    it.each(['their own link', 'their name'])(
      'finds whoever has voted by %s, and deletes their vote and their name on it',
      async (by) => {
        const { publicId, eventId, ana } = await seedListed();
        const request =
          by === 'their name' ? { publicId, name: ' ANA ' } : byLink(publicId, ana.token);
        const voteOfAna = {
          title: 'Cena de verano',
          vote: { name: 'Ana', castAt: anyDate },
          listed: 'Ana',
        };

        expect(await ask(request, false)).toEqual({
          outcome: 'found',
          ...voteOfAna,
        });
        expect(await names(publicId)).toEqual(['Ana']);
        expect(await listedIn(eventId)).toEqual(['Ana', 'Hugo']);

        expect(await ask(request, true)).toEqual({
          outcome: 'deleted',
          ...voteOfAna,
        });
        expect(await names(publicId)).toEqual([]);
        expect(await listedIn(eventId)).toEqual(['Hugo']);
      },
    );

    it.each(['their own link', 'their name'])(
      'finds whoever has not voted by %s, and deletes their name on it',
      async (by) => {
        const { publicId, eventId, hugo } = await seedListed();
        const request =
          by === 'their name' ? { publicId, name: 'hugo' } : byLink(publicId, hugo.token);
        const nameOfHugo = { title: 'Cena de verano', vote: null, listed: 'Hugo' };

        expect(await ask(request, false)).toEqual({
          outcome: 'found',
          ...nameOfHugo,
        });
        expect(await listedIn(eventId)).toEqual(['Ana', 'Hugo']);

        expect(await ask(request, true)).toEqual({
          outcome: 'deleted',
          ...nameOfHugo,
        });
        expect(await listedIn(eventId)).toEqual(['Ana']);
        expect(await names(publicId)).toEqual(['Ana']);
      },
    );

    describe('whose people came from a saved list', () => {
      const saveList = async (accountId: string, ...people: string[]) => {
        const id = randomUUID();
        const list = { id, name: 'Familia', people: people.map((name) => ({ name })) };
        await createVoterLists(db).save(accountId, list);
        return id;
      };

      async function seedFromSaved(saved: string[], ...onTheEvent: string[]) {
        const { publicId, eventId } = await seedEvent(db, { ...cena, votes: [] });
        const [event] = await db
          .select({ ownerId: events.ownerId })
          .from(events)
          .where(eq(events.id, eventId!));
        const listId = await saveList(event!.ownerId, ...saved);
        const people = await storeVoters(db, eventId!, onTheEvent, listId);
        return { publicId, eventId: eventId!, ownerId: event!.ownerId, listId, people };
      }

      const savedIn = async (accountId: string, listId: string) =>
        (await createVoterLists(db).of(accountId))
          .find(({ id }) => id === listId)
          ?.people.map(({ name }) => name)
          .sort();

      it.each(['their own link', 'their name'])(
        'finds them on it too by %s, and deletes their name on both',
        async (by) => {
          const seeded = await seedFromSaved(['ana', 'Hugo'], 'Ana', 'Hugo');
          const { publicId, eventId, ownerId, listId, people } = seeded;
          const request =
            by === 'their name' ? { publicId, name: 'Ana' } : byLink(publicId, people[0]!.token);
          const nameOfAna = { title: 'Cena de verano', vote: null, listed: 'Ana', saved: 'ana' };

          expect(await ask(request, false)).toEqual({
            outcome: 'found',
            ...nameOfAna,
          });
          expect(await savedIn(ownerId, listId)).toEqual(['Hugo', 'ana']);

          expect(await ask(request, true)).toEqual({
            outcome: 'deleted',
            ...nameOfAna,
          });
          expect(await listedIn(eventId)).toEqual(['Hugo']);
          expect(await savedIn(ownerId, listId)).toEqual(['Hugo']);
        },
      );

      it('finds them by their name once they are on it alone, taken out of the event', async () => {
        const { publicId, eventId, ownerId, listId } = await seedFromSaved(['Ana', 'Eva'], 'Ana');
        const request = { publicId, name: 'eva' };
        const nameOfEva = { title: 'Cena de verano', vote: null, saved: 'Eva' };

        expect(await ask(request, false)).toEqual({
          outcome: 'found',
          ...nameOfEva,
        });
        expect(await ask(request, true)).toEqual({
          outcome: 'deleted',
          ...nameOfEva,
        });

        expect(await listedIn(eventId)).toEqual(['Ana']);
        expect(await savedIn(ownerId, listId)).toEqual(['Ana']);
        expect(await ask(request, true)).toMatchObject({
          outcome: 'no vote',
          title: 'Cena de verano',
        });
      });

      it('deletes the saved list with its last person, and no other', async () => {
        const { publicId, ownerId, listId } = await seedFromSaved(['Ana'], 'Ana', 'Hugo');
        const work = await saveList(ownerId, 'Luis');

        await ask({ publicId, name: 'Ana' }, true);

        expect(await savedIn(ownerId, listId)).toBeUndefined();
        expect(await savedIn(ownerId, work)).toEqual(['Luis']);
      });

      it('deletes them from what is being saved meanwhile', async () => {
        const { publicId, ownerId, listId } = await seedFromSaved(['Ana', 'Hugo'], 'Ana', 'Hugo');

        const { deletion } = await db.transaction(async (tx) => {
          const lists = createVoterLists(tx);
          const kept = (await lists.of(ownerId)).find(({ id }) => id === listId)!;
          await lists.save(ownerId, { ...kept, name: 'Los míos' }, kept.version);
          const deletion = ask({ publicId, name: 'Ana' }, true);
          await waitingInTheDatabase(pool, 1);
          return { deletion };
        });

        expect(await deletion).toMatchObject({ outcome: 'deleted', saved: 'Ana' });
        expect(await savedIn(ownerId, listId)).toEqual(['Hugo']);
      });

      it('leaves alone somebody of that name on another list, who may be another person', async () => {
        const { publicId, ownerId } = await seedFromSaved(['Ana', 'Hugo'], 'Ana', 'Hugo');
        const work = await saveList(ownerId, 'Ana', 'Luis');

        await ask({ publicId, name: 'Ana' }, true);
        const luis = await ask({ publicId, name: 'Luis' }, true);

        expect(luis.outcome).toBe('no vote');
        expect(await savedIn(ownerId, work)).toEqual(['Ana', 'Luis']);
      });

      it('finds them on it alone, and leaves the vote of an organizer of the same name', async () => {
        const seeded = await seedFromSaved(['Ana', 'Hugo'], 'Hugo');
        const { publicId, eventId, ownerId, listId } = seeded;
        await db.insert(participations).values({ eventId, name: 'Ana', byOrganizer: true });

        expect(await ask({ publicId, name: 'Ana' }, true)).toEqual({
          outcome: 'deleted',
          title: 'Cena de verano',
          vote: null,
          saved: 'Ana',
          organizerToo: true,
        });
        expect(await savedIn(ownerId, listId)).toEqual(['Hugo']);
        expect(await db.$count(participations, eq(participations.eventId, eventId))).toBe(1);
      });

      it('leaves that vote too once they are on neither list', async () => {
        const { publicId, eventId } = await seedFromSaved(['Hugo'], 'Hugo');
        await db.insert(participations).values({ eventId, name: 'Ana', byOrganizer: true });

        expect(await ask({ publicId, name: 'Ana' }, true)).toEqual({
          outcome: 'only its organizer',
          title: 'Cena de verano',
        });
        expect(await db.$count(participations, eq(participations.eventId, eventId))).toBe(1);
      });
    });

    it('deletes none by a name that the organizer has voted under too', async () => {
      const { publicId, eventId } = await seedListed();
      await db.insert(participations).values({ eventId, name: 'Hugo', byOrganizer: true });

      expect(await ask({ publicId, name: 'Hugo' }, true)).toEqual({
        outcome: 'several',
        title: 'Cena de verano',
        count: 2,
      });
      expect(await listedIn(eventId)).toEqual(['Ana', 'Hugo']);
    });

    it('finds nobody by the link of a person of another event', async () => {
      const { publicId } = await seedListed();
      const other = await seedListed();

      expect(await ask(byLink(publicId, other.ana.token), true)).toEqual({
        outcome: 'no vote',
        title: 'Cena de verano',
      });
    });

    it('opens the event to nobody else once its last person goes', async () => {
      const { publicId, eventId } = await seedListed();
      await ask({ publicId, name: 'Ana' }, true);
      await ask({ publicId, name: 'Hugo' }, true);

      const [event] = await db.select().from(events).where(eq(events.id, eventId));
      expect(await listedIn(eventId)).toEqual([]);
      expect(event?.voterListName).toBe('Familia');
    });
  });

  describe('in an event that asks its voters for an email', () => {
    const eva = 'eva@example.com';

    async function seedVerified() {
      const seeded = await seedEvent(db, { ...cena, voterIdentity: 'verified' });
      const eventId = seeded.eventId!;
      for (const email of [eva, 'mar@example.com']) {
        const emailFingerprint = fingerprintOf(eventId, email);
        await db.insert(emailProofs).values([
          { eventId, tokenHash: `${email} phone ${eventId}`, emailFingerprint },
          { eventId, tokenHash: `${email} laptop ${eventId}`, emailFingerprint },
        ]);
      }
      await db
        .update(participations)
        .set({ emailFingerprint: fingerprintOf(eventId, eva) })
        .where(and(eq(participations.eventId, eventId), eq(participations.name, 'Luis')));
      return { ...seeded, eventId };
    }

    const confirmations = (eventId: string, email: string) =>
      db.$count(emailProofs, eq(emailProofs.emailFingerprint, fingerprintOf(eventId, email)));

    it('says the vote of the email and deletes nothing without the confirmation', async () => {
      const { publicId, eventId } = await seedVerified();

      expect(await byEmail(publicId, eva, false)).toEqual({
        outcome: 'found',
        title: 'Cena de verano',
        vote: { name: 'Luis', castAt: anyDate },
      });
      expect(await names(publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
      expect(await confirmations(eventId, eva)).toBe(2);
    });

    it('deletes the vote with every confirmation of its email, and nothing else', async () => {
      const [{ publicId, eventId }, other] = [await seedVerified(), await seedVerified()];

      expect(await byEmail(publicId, eva)).toMatchObject({
        outcome: 'deleted',
        vote: { name: 'Luis' },
      });

      expect(await names(publicId)).toEqual(['Marta López', 'Pablo']);
      expect(await confirmations(eventId, eva)).toBe(0);
      expect(await confirmations(eventId, 'mar@example.com')).toBe(2);
      expect(await names(other.publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
      expect(await confirmations(other.eventId, eva)).toBe(2);
    });

    it.each(['Luis', 'Nadie'])(
      'looks for nobody by a name, whether somebody has it there or not (%s)',
      async (name) => {
        const { publicId, eventId } = await seedVerified();

        expect(await ask({ publicId, name }, true)).toEqual({
          outcome: 'asks for email',
          title: 'Cena de verano',
        });
        expect(await names(publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
        expect(await confirmations(eventId, eva)).toBe(2);
      },
    );

    it('deletes the confirmations of an email that has not voted', async () => {
      const { publicId, eventId } = await seedVerified();
      const mar = 'mar@example.com';

      expect(await byEmail(publicId, mar, false)).toMatchObject({ outcome: 'found', vote: null });
      expect(await confirmations(eventId, mar)).toBe(2);
      expect(await byEmail(publicId, mar)).toMatchObject({ outcome: 'deleted', vote: null });

      expect(await confirmations(eventId, mar)).toBe(0);
      expect(await names(publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
    });

    it('finds the vote by the edit link of any device that confirmed its email', async () => {
      const { publicId, eventId } = await seedVerified();
      const laptop = 'a token of the laptop';
      await db.insert(emailProofs).values({
        eventId,
        tokenHash: hashCapabilityToken(laptop),
        emailFingerprint: fingerprintOf(eventId, eva),
      });

      expect(await ask(byLink(publicId, laptop), true)).toMatchObject({
        outcome: 'deleted',
        vote: { name: 'Luis' },
      });
      expect(await names(publicId)).toEqual(['Marta López', 'Pablo']);
      expect(await confirmations(eventId, eva)).toBe(0);
    });

    it('finds nothing of an email never confirmed there', async () => {
      const { publicId } = await seedVerified();

      expect(await byEmail(publicId, 'nadie@example.com')).toEqual({
        outcome: 'no vote',
        title: 'Cena de verano',
      });
    });

    it('says when the event asks for no email', async () => {
      const { publicId } = await seedEvent(db, cena);

      expect(await byEmail(publicId, eva)).toEqual({
        outcome: 'no email',
        title: 'Cena de verano',
      });
    });
  });

  describe("by the email of the organizer's account", () => {
    const ana = { name: 'Ana', email: 'ana.ruiz@gmail.com' };

    async function seedOwnVote(seed: EventSeed, name: string | null) {
      const seeded = await seedEvent(db, { ...seed, organizer: ana });
      const [own] = await db
        .insert(participations)
        .values({ eventId: seeded.eventId!, name, byOrganizer: true })
        .returning({ id: participations.id });
      return { ...seeded, eventId: seeded.eventId!, own: own!.id };
    }
    const votes = (eventId: string) =>
      db.$count(participations, eq(participations.eventId, eventId));

    it('says their own vote in an anonymous event and deletes nothing without the confirmation', async () => {
      const { publicId, eventId } = await seedOwnVote(cafe, null);

      expect(await byEmail(publicId, ana.email, false)).toEqual({
        outcome: 'found',
        title: 'Café',
        vote: { name: null, castAt: anyDate },
      });
      expect(await votes(eventId)).toBe(3);
    });

    it('deletes that vote and no other', async () => {
      const { publicId, eventId, own } = await seedOwnVote(cafe, null);

      expect(await byEmail(publicId, ana.email)).toEqual({
        outcome: 'deleted',
        title: 'Café',
        vote: { name: null, castAt: anyDate },
      });
      expect(await votes(eventId)).toBe(2);
      expect(await db.$count(participations, eq(participations.id, own))).toBe(0);
    });

    it('knows the account by any way of writing its mailbox', async () => {
      const { publicId, eventId } = await seedOwnVote(cafe, null);

      expect(await byEmail(publicId, 'anaruiz+qando@gmail.com')).toMatchObject({
        outcome: 'deleted',
      });
      expect(await votes(eventId)).toBe(2);
    });

    it('tells their vote from another of the same name', async () => {
      const { publicId, eventId, own } = await seedOwnVote(
        { ...cena, votes: [{ name: 'Ana', states: ['available', 'preferred'] }] },
        'Ana',
      );

      expect(await byEmail(publicId, ana.email)).toMatchObject({
        outcome: 'deleted',
        vote: { name: 'Ana' },
      });
      expect(await names(publicId)).toEqual(['Ana']);
      expect(await db.$count(participations, eq(participations.id, own))).toBe(0);
      expect(await votes(eventId)).toBe(1);
    });

    it('says when they have no vote of their own, though others have voted', async () => {
      const { publicId, eventId } = await seedEvent(db, { ...cafe, organizer: ana });

      expect(await byEmail(publicId, ana.email)).toEqual({
        outcome: 'organizer without vote',
        title: 'Café',
      });
      expect(await votes(eventId!)).toBe(2);
    });

    it('says so too in an event with a list where somebody has not voted', async () => {
      const { publicId, eventId } = await seedEvent(db, { ...cena, votes: [], organizer: ana });
      await storeVoters(db, eventId!, ['Hugo']);

      expect(await byEmail(publicId, ana.email)).toEqual({
        outcome: 'organizer without vote',
        title: 'Cena de verano',
      });
      expect(await db.$count(eventVoters, eq(eventVoters.eventId, eventId!))).toBe(1);
    });

    it("leaves it alone for anybody else's email", async () => {
      const { publicId, eventId } = await seedOwnVote(cafe, null);

      expect(await byEmail(publicId, 'eva@example.com')).toEqual({
        outcome: 'no email',
        title: 'Café',
      });
      expect(await votes(eventId)).toBe(3);
    });

    describe('in an event that asks its voters for an email', () => {
      const seedVerified = () =>
        seedEvent(db, { ...cena, voterIdentity: 'verified', organizer: ana });
      const sendWithCode = (eventId: string, name: string) =>
        db
          .update(participations)
          .set({ emailFingerprint: fingerprintOf(eventId, ana.email) })
          .where(and(eq(participations.eventId, eventId), eq(participations.name, name)));

      it('finds the vote they had sent with a code, by any way of writing its mailbox', async () => {
        const { publicId, eventId } = await seedVerified();
        await sendWithCode(eventId!, 'Pablo');

        expect(await byEmail(publicId, 'anaruiz+qando@gmail.com')).toMatchObject({
          outcome: 'deleted',
          vote: { name: 'Pablo' },
        });
        expect(await names(publicId)).toEqual(['Luis', 'Marta López']);
      });

      it('leaves that vote alone when it is asked for by its name', async () => {
        const { publicId, eventId } = await seedVerified();
        await sendWithCode(eventId!, 'Pablo');

        expect(await ask({ publicId, name: 'Pablo' }, true)).toEqual({
          outcome: 'asks for email',
          title: 'Cena de verano',
        });
        expect(await names(publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
      });

      it('deletes with their own vote what confirmed their email, before the secret was changed and since', async () => {
        const seeded = await seedVerified();
        const [publicId, eventId] = [seeded.publicId, seeded.eventId!];
        const before = voterFingerprints('the secret before')(eventId, ana.email);
        await db
          .insert(participations)
          .values({ eventId, name: 'Ana', byOrganizer: true, emailFingerprint: before });
        await db.insert(emailProofs).values([
          { eventId, tokenHash: 'a phone', emailFingerprint: before },
          { eventId, tokenHash: 'a laptop', emailFingerprint: fingerprintOf(eventId, ana.email) },
        ]);

        expect(await byEmail(publicId, ana.email)).toMatchObject({
          outcome: 'deleted',
          vote: { name: 'Ana' },
        });
        expect(await storedRows(db, eventId)).toMatchObject({
          participations: 3,
          emailProofs: 0,
        });
      });

      it('says no vote has their email, as any voter is told, when they have not voted', async () => {
        const { publicId } = await seedVerified();

        expect(await byEmail(publicId, ana.email)).toEqual({
          outcome: 'no vote',
          title: 'Cena de verano',
        });
        expect(await names(publicId)).toEqual(['Luis', 'Marta López', 'Pablo']);
      });
    });
  });

  describe('once a vote or a name was deleted there on request', () => {
    const ana = { name: 'Ana', email: 'ana@example.com' };
    const firstDeletionIn = async (publicId: string) => {
      const [event] = await db
        .select({ since: events.deletionsOnRequestSince })
        .from(events)
        .where(eq(events.publicId, publicId));
      return event!.since;
    };
    type Seeded = Awaited<ReturnType<typeof seedEvent>>;
    const voteWith = (seeded: Seeded, token: string, name: string) => {
      const votes = Object.fromEntries(seeded.optionIds.map((id) => [id, 'available' as const]));
      return createParticipations(db, fingerprintOf, testVoterTokens).transaction((ballot) =>
        ballot.add(seeded.eventId!, { tokenHash: hashCapabilityToken(token) }, { name, votes }),
      );
    };

    // A test's votes and its first deletion may fall in the same millisecond.
    const castLongBefore = (eventId: string) =>
      db
        .update(participations)
        .set({ createdAt: new Date('2026-06-20T18:00:00Z') })
        .where(eq(participations.eventId, eventId));

    it('says since when beside the vote of a name, which may be the other of two voters', async () => {
      const seeded = await seedEvent(db, {
        ...cena,
        votes: [
          { name: 'Marta', states: ['available', 'preferred'] },
          { name: 'Marta', states: ['unavailable', 'available'] },
        ],
      });
      const { publicId } = seeded;
      await castLongBefore(seeded.eventId!);
      await ask(byLink(publicId, seeded.votes[0]!.token), true);
      const theOther = {
        title: 'Cena de verano',
        vote: { name: 'Marta', castAt: anyDate },
        deletionsSince: anyDate,
      };

      expect(await ask({ publicId, name: 'Marta' }, false)).toEqual({
        outcome: 'found',
        ...theOther,
      });
      expect(await names(publicId)).toEqual(['Marta']);
      expect(await ask({ publicId, name: 'Marta' }, true)).toEqual({
        outcome: 'deleted',
        ...theOther,
      });
      expect(await names(publicId)).toEqual([]);
    });

    it('says since when beside a vote cast later with the link of the one deleted', async () => {
      const seeded = await seedEvent(db, cena);
      const marta = byLink(seeded.publicId, seeded.votes[1]!.token);
      await ask(marta, true);
      await voteWith(seeded, marta.token, 'Hugo');

      expect(await ask(marta, false)).toEqual({
        outcome: 'found',
        title: 'Cena de verano',
        vote: { name: 'Hugo', castAt: anyDate },
        deletionsSince: await firstDeletionIn(seeded.publicId),
      });
    });

    describe('when it finds nothing, as what is asked for may be what was deleted', () => {
      const threeMartas: EventSeed = {
        ...cena,
        votes: Array.from({ length: 3 }, () => ({
          name: 'Marta',
          states: ['available', 'preferred'],
        })),
      };
      type Link = ReturnType<typeof byLink>;

      it.each<[string, EventSeed, (link: Link) => VoterRequest, object]>([
        ['the same link', cena, (link) => link, { outcome: 'no vote' }],
        [
          'a name that nobody has now',
          cena,
          ({ publicId }) => ({ publicId, name: 'Marta López' }),
          { outcome: 'no vote' },
        ],
        [
          'a name that several still have',
          threeMartas,
          ({ publicId }) => ({ publicId, name: 'Marta' }),
          { outcome: 'several', count: 2 },
        ],
        [
          'a name in an anonymous event',
          cafe,
          ({ publicId }) => ({ publicId, name: 'Marta' }),
          { outcome: 'anonymous' },
        ],
        [
          'a name in an event that asks for the email',
          { ...cena, voterIdentity: 'verified' },
          ({ publicId }) => ({ publicId, name: 'Luis' }),
          { outcome: 'asks for email' },
        ],
        [
          'an email in an event that asks for none',
          cena,
          ({ publicId }) => ({ publicId, email: 'eva@example.com' }),
          { outcome: 'no email' },
        ],
        [
          'the email of an organizer who has not voted',
          { ...cena, organizer: ana },
          ({ publicId }) => ({ publicId, email: ana.email }),
          { outcome: 'organizer without vote' },
        ],
      ])('says since when of %s', async (_what, seed, request, nothing) => {
        const seeded = await seedEvent(db, seed);
        const deleted = byLink(seeded.publicId, seeded.votes[1]!.token);
        await ask(deleted, true);

        expect(await ask(request(deleted), true)).toEqual({
          ...nothing,
          title: seed.title,
          deletionsSince: await firstDeletionIn(seeded.publicId),
        });
      });

      it('says since when of a name that only the organizer has now', async () => {
        const seeded = await seedEvent(db, cena);
        await db
          .insert(participations)
          .values({ eventId: seeded.eventId!, name: 'Ana', byOrganizer: true });
        await ask(byLink(seeded.publicId, seeded.votes[1]!.token), true);

        expect(await ask({ publicId: seeded.publicId, name: 'Ana' }, true)).toEqual({
          outcome: 'only its organizer',
          title: 'Cena de verano',
          deletionsSince: anyDate,
        });
      });
    });

    it('takes a vote cast at that very instant for a later one', async () => {
      const seeded = await seedEvent(db, cena);
      await ask(byLink(seeded.publicId, seeded.votes[1]!.token), true);
      await db
        .update(participations)
        .set({ createdAt: (await firstDeletionIn(seeded.publicId))! })
        .where(eq(participations.eventId, seeded.eventId!));

      expect(await ask(byLink(seeded.publicId, seeded.votes[0]!.token), false)).toMatchObject({
        vote: { name: 'Luis' },
        deletionsSince: anyDate,
      });
    });

    it('says nothing of it beside a vote that its link held before', async () => {
      const seeded = await seedEvent(db, cena);
      await castLongBefore(seeded.eventId!);
      await ask(byLink(seeded.publicId, seeded.votes[1]!.token), true);

      expect(await ask(byLink(seeded.publicId, seeded.votes[0]!.token), false)).toEqual({
        outcome: 'found',
        title: 'Cena de verano',
        vote: { name: 'Luis', castAt: anyDate },
      });
    });

    it("says since when beside the organizer's own vote, also when it was cast before", async () => {
      const seeded = await seedEvent(db, { ...cena, organizer: ana });
      await db
        .insert(participations)
        .values({ eventId: seeded.eventId!, name: 'Ana', byOrganizer: true });
      await castLongBefore(seeded.eventId!);
      await ask(byLink(seeded.publicId, seeded.votes[1]!.token), true);

      expect(await byEmail(seeded.publicId, ana.email, false)).toEqual({
        outcome: 'found',
        title: 'Cena de verano',
        vote: { name: 'Ana', castAt: anyDate },
        deletionsSince: anyDate,
      });
    });

    describe('in an event that asks its voters for an email', () => {
      async function seedVerified() {
        const seeded = await seedEvent(db, { ...cena, voterIdentity: 'verified' });
        const eventId = seeded.eventId!;
        const emailFingerprint = fingerprintOf(eventId, 'eva@example.com');
        const laptop = 'a token of the laptop';
        await db
          .insert(emailProofs)
          .values({ eventId, tokenHash: hashCapabilityToken(laptop), emailFingerprint });
        await db
          .update(participations)
          .set({ emailFingerprint })
          .where(and(eq(participations.eventId, eventId), eq(participations.name, 'Luis')));
        await castLongBefore(eventId);
        return { ...seeded, eventId, laptop };
      }

      it.each(['email', 'link'])(
        'says since when beside the vote of an email, cast before, found by its %s',
        async (by) => {
          const seeded = await seedVerified();
          const { publicId, laptop } = seeded;
          await ask(byLink(publicId, seeded.votes[1]!.token), true);
          const request =
            by === 'email' ? { publicId, email: 'eva@example.com' } : byLink(publicId, laptop);

          expect(await ask(request, false)).toEqual({
            outcome: 'found',
            title: 'Cena de verano',
            vote: { name: 'Luis', castAt: anyDate },
            deletionsSince: anyDate,
          });
        },
      );

      it('says since when beside an email confirmed again, whose vote may be one of those deleted', async () => {
        const { publicId, eventId } = await seedVerified();
        const emailFingerprint = fingerprintOf(eventId, 'mar@example.com');
        await db
          .insert(emailProofs)
          .values({ eventId, tokenHash: 'mar, on the phone', emailFingerprint });
        await byEmail(publicId, 'eva@example.com');

        expect(await byEmail(publicId, 'mar@example.com', false)).toEqual({
          outcome: 'found',
          title: 'Cena de verano',
          vote: null,
          deletionsSince: anyDate,
        });
      });

      it('has had none when only the confirmation of an email was deleted', async () => {
        const { publicId, eventId } = await seedVerified();
        await db
          .delete(participations)
          .where(and(eq(participations.eventId, eventId), eq(participations.name, 'Luis')));

        expect(await byEmail(publicId, 'eva@example.com')).toMatchObject({ outcome: 'deleted' });
        expect(await firstDeletionIn(publicId)).toBeNull();
      });
    });

    describe('in an event with a list of who votes', () => {
      async function seedListed(...saved: string[]) {
        const seeded = await seedEvent(db, { ...cena, votes: [], organizer: ana });
        const eventId = seeded.eventId!;
        const [event] = await db
          .select({ ownerId: events.ownerId })
          .from(events)
          .where(eq(events.id, eventId));
        const listId = randomUUID();
        await createVoterLists(db).save(event!.ownerId, {
          id: listId,
          name: 'Familia',
          people: saved.map((name) => ({ name })),
        });
        const [hugo, eva] = await storeVoters(db, eventId, ['Hugo', 'Eva'], listId);
        return { ...seeded, eventId, hugo: hugo!, eva: eva! };
      }

      it('says nothing of it beside a person found by their own link, voted since or not', async () => {
        const { publicId, eventId, optionIds, hugo, eva } = await seedListed('Luis');
        await ask(byLink(publicId, hugo.token), true);
        const person = { title: 'Cena de verano', listed: 'Eva' };

        expect(await ask(byLink(publicId, eva.token), false)).toEqual({
          outcome: 'found',
          ...person,
          vote: null,
        });
        const votes = Object.fromEntries(optionIds.map((id) => [id, 'available' as const]));
        await createParticipations(db, fingerprintOf, testVoterTokens).transaction((ballot) =>
          ballot.add(eventId, { voterId: eva.id }, { name: 'Eva', votes }),
        );
        expect(await ask(byLink(publicId, eva.token), false)).toEqual({
          outcome: 'found',
          ...person,
          vote: { name: 'Eva', castAt: anyDate },
        });
      });

      it.each([
        ['Hugo', { listed: 'Hugo' }],
        ['Luis', { saved: 'Luis' }],
      ])(
        'says since when beside a name on its list, or on the saved one alone (%s)',
        async (name, on) => {
          const { publicId, eva } = await seedListed('Luis');
          await ask(byLink(publicId, eva.token), true);

          expect(await ask({ publicId, name }, false)).toEqual({
            outcome: 'found',
            title: 'Cena de verano',
            vote: null,
            ...on,
            deletionsSince: anyDate,
          });
        },
      );

      it.each(['Hugo', 'Luis'])(
        'has had one once a name was deleted, from its list or from the saved one alone (%s)',
        async (name) => {
          const { publicId } = await seedListed('Luis');
          const request = { publicId, name };

          expect(await ask(request, false)).toMatchObject({ outcome: 'found', vote: null });
          expect(await firstDeletionIn(publicId)).toBeNull();
          expect(await ask(request, true)).toMatchObject({ outcome: 'deleted', vote: null });
          expect(await firstDeletionIn(publicId)).toEqual(anyDate);
        },
      );
    });

    it('keeps when the first one was, in that event alone', async () => {
      const seeded = await seedEvent(db, cena);
      const other = await seedEvent(db, { ...cena, title: 'Comida' });
      const before = Date.now();
      await ask(byLink(seeded.publicId, seeded.votes[0]!.token), true);

      const first = await firstDeletionIn(seeded.publicId);
      expect(Math.abs(first!.getTime() - before)).toBeLessThan(5000);
      expect(await firstDeletionIn(other.publicId)).toBeNull();
    });

    it('keeps the first one after the next', async () => {
      const seeded = await seedEvent(db, cena);
      const longAgo = new Date('2026-06-21T09:12:00Z');
      await ask(byLink(seeded.publicId, seeded.votes[0]!.token), true);
      await db
        .update(events)
        .set({ deletionsOnRequestSince: longAgo })
        .where(eq(events.publicId, seeded.publicId));

      await ask(byLink(seeded.publicId, seeded.votes[1]!.token), true);

      expect(await firstDeletionIn(seeded.publicId)).toEqual(longAgo);
    });
  });

  it('says a cancelled event has no votes left', async () => {
    const seeded = await seedEvent(db, { ...cena, outcome: 'cancelled' });

    expect(await ask({ publicId: seeded.publicId, name: 'Marta López' }, true)).toEqual({
      outcome: 'cancelled',
      title: 'Cena de verano',
    });
    // Its votes went with it, and so did their tokens: any edit link answers the same.
    expect(await ask(byLink(seeded.publicId, 'Hy4mQ7vZ2xT9bLm4Np0RsA'), true)).toEqual({
      outcome: 'cancelled',
      title: 'Cena de verano',
    });
  });

  describe('while a vote is being stored', () => {
    const whileVoting = async (
      publicId: string,
      store: (client: pg.PoolClient) => Promise<void>,
    ) => {
      const client = await pool.connect();
      await client.query('begin');
      await client.query('select id from events where public_id = $1 for share', [publicId]);
      await store(client);
      return {
        async commit() {
          // Long enough for a deletion that did not wait to have answered already.
          await new Promise((resolve) => setTimeout(resolve, 300));
          await client.query('commit');
          client.release();
        },
      };
    };

    it('deletes none when a second vote of that name is cast meanwhile', async () => {
      const seeded = await seedEvent(db, cena);
      const voting = await whileVoting(seeded.publicId, (client) =>
        client
          .query(
            "insert into participations (event_id, name, edit_token_hash) values ($1, 'marta lópez', 'second-marta')",
            [seeded.eventId],
          )
          .then(() => undefined),
      );

      const deletion = ask({ publicId: seeded.publicId, name: 'Marta López' }, true);
      await voting.commit();

      expect(await deletion).toEqual({ outcome: 'several', title: 'Cena de verano', count: 2 });
      expect(await storedRows(db, seeded.eventId!)).toMatchObject({ participations: 4 });
    });

    it('finds no vote when the one of that name is renamed meanwhile', async () => {
      const seeded = await seedEvent(db, cena);
      const voting = await whileVoting(seeded.publicId, (client) =>
        client
          .query("update participations set name = 'Martina' where name = 'Marta López'")
          .then(() => undefined),
      );

      const deletion = ask({ publicId: seeded.publicId, name: 'Marta López' }, true);
      await voting.commit();

      expect(await deletion).toEqual({ outcome: 'no vote', title: 'Cena de verano' });
      expect(await names(seeded.publicId)).toEqual(['Luis', 'Martina', 'Pablo']);
    });
  });

  it('says no event has a link that leads nowhere', async () => {
    await seedEvent(db, cena);

    expect(await ask({ publicId: 'k3JdQ9vZ2xT9bLm4Np0Rs8', name: 'Marta López' }, true)).toEqual({
      outcome: 'no event',
    });
  });
});
