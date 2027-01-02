import type { EventVoterList, ManagedEvent } from '@qando/contracts/management';
import type { VoterIdentity } from '@qando/contracts/public-events';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken } from '../../capability-token.js';
import {
  testDependencies,
  testSessionCookie,
  testTrustedOrigin,
  testVoterTokens,
  type TestSavedList,
} from '../../test/test-dependencies.js';
import type { StoredManagedEvent } from './managed-events.js';

const token = 'Zx81aB2cD4eF6gH8iJ0kLm';
const otherToken = 'Bq55aB2cD4eF6gH8iJ0kLm';
const july6 = '6a1e0c9b-1f4e-4b8e-9a51-0c1d2e3f4a06';
const beforeDeadline = '2026-06-15T08:00:00Z';
const afterDeadline = '2026-07-02T08:00:00Z';

const familyId = '3f0c8c1e-7c0f-4a57-8f3a-0d9a7f5b1e01';
const padelId = '4a1d9d2f-8d10-4b68-9a4b-1e0b806c2f02';
const idOf = {
  Ana: '9b1f6d2a-5e43-4c1b-a7d8-2f6c3e4b5a02',
  Hugo: 'c2a7e9d4-1b6f-4d38-9e05-7a8b9c0d1e03',
  Luis: 'd3b8f0e5-2c70-4e49-8f16-8b9c0d1e2f04',
} as const;
type Somebody = keyof typeof idOf;

const people = (...names: string[]) => names.map((name) => ({ name }));
const many = (count: number) => people(...Array.from({ length: count }, (_, n) => `Persona ${n}`));

const voter = (
  name: Somebody,
  { linkSent = false, voted = false }: { linkSent?: boolean; voted?: boolean } = {},
) => ({ id: idOf[name], name, token: testVoterTokens.of(idOf[name]), linkSent, voted });

const familyOf = (...people: EventVoterList['people']): EventVoterList => ({
  id: familyId,
  name: 'Familia',
  people,
});

const vote = { [july6]: 'available' } as const;

const cena: StoredManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  closesAt: new Date('2026-07-01T21:59:59.999Z'),
  options: [{ id: july6, dates: { kind: 'single', date: '2026-07-06' }, time: null }],
  confirmedOption: null,
  participationId: 'k3Jd9',
  resultsId: 'Qw7p2',
  voterIdentity: 'named',
  voterList: null,
  organizerVote: null,
  votes: [],
  emails: [],
};
const confirmed = { state: 'confirmed', confirmedOption: cena.options[0]! } as const;

describe('who votes in an event', () => {
  let savedLists: TestSavedList[];

  beforeEach(() => {
    savedLists = [
      { ownerId: 'ana', id: familyId, name: 'Familia', people: people('Luis', 'Ana', 'Hugo') },
      { ownerId: 'ana', id: padelId, name: 'Pádel', people: people('hugo', 'Eva') },
      { ownerId: 'luis', id: july6, name: 'Trabajo', people: people('Marta') },
    ];
  });

  const savedPeople = (listId: string) =>
    savedLists.find(({ id }) => id === listId)?.people.map(({ name }) => name);

  function appWith(event: Partial<StoredManagedEvent> = {}, now = beforeDeadline) {
    return createApp(
      testDependencies({
        managedEvents: {
          k3Jd9: {
            status: 'found',
            managementTokenHash: hashCapabilityToken(token),
            ownerId: 'ana',
            event: { ...cena, ...event },
          },
          c4nc3: { status: 'cancelled', title: 'Café' },
        },
        savedLists,
        now: new Date(now),
      }),
    );
  }

  type App = ReturnType<typeof appWith>;

  const signed = (sent: request.Test, accountId = 'ana') =>
    sent.set('Cookie', `${testSessionCookie}=${accountId}`).set('Origin', testTrustedOrigin);

  const listIn = (response: request.Response) => (response.body as ManagedEvent).voterList;
  const namesIn = (response: request.Response) => listIn(response)?.people.map(({ name }) => name);
  const codeIn = (response: request.Response) =>
    (response.body as { error: { code: string } }).error.code;
  const read = (app: App) => request(app).get('/api/events/k3Jd9').set('X-Management-Token', token);

  async function expectRefused(app: App, sent: request.Test, status: number, code: string) {
    const before = (await read(app)).body as ManagedEvent;
    const saved = structuredClone(savedLists);

    const response = await sent;

    expect([response.status, codeIn(response)]).toEqual([status, code]);
    expect((await read(app)).body).toEqual(before);
    expect(savedLists).toEqual(saved);
  }

  const credentials: [string, (sent: request.Test) => request.Test, number, string][] = [
    ['no credential', (sent) => sent, 401, 'UNAUTHENTICATED'],
    [
      'the token of another event',
      (sent) => sent.set('X-Management-Token', otherToken),
      403,
      'FORBIDDEN',
    ],
    ['the session of another account', (sent) => signed(sent, 'luis'), 403, 'FORBIDDEN'],
  ];

  describe('reading it', () => {
    it('answers that anybody votes, without a list', async () => {
      expect((await read(appWith())).body).not.toHaveProperty('voterList');
    });

    it('answers the list in alphabetical order, each person with their link and where they are', async () => {
      const voterList = familyOf(
        voter('Luis', { linkSent: true, voted: true }),
        voter('Ana', { linkSent: true }),
        voter('Hugo'),
      );

      const response = await read(appWith({ voterList }));

      expect(listIn(response)).toEqual(
        familyOf(
          voter('Ana', { linkSent: true }),
          voter('Hugo'),
          voter('Luis', { linkSent: true, voted: true }),
        ),
      );
    });
  });

  describe('PUT /api/events/:id/voters', () => {
    const choose = (app: App, listId: string | null, ...replaced: Somebody[]) =>
      request(app)
        .put('/api/events/k3Jd9/voters')
        .send({ listId, replacesVoterIds: replaced.map((name) => idOf[name]) });

    it('gives the event the people of one of the account’s lists, each with a link of their own', async () => {
      const app = appWith();

      const response = await signed(choose(app, familyId));

      expect(response.status).toBe(200);
      const chosen = listIn(response)!;
      expect([chosen.id, chosen.name]).toEqual([familyId, 'Familia']);
      expect(chosen.people).toEqual(
        ['Ana', 'Hugo', 'Luis'].map((name, index) => {
          const { id } = chosen.people[index]!;
          return { id, name, token: testVoterTokens.of(id), linkSent: false, voted: false };
        }),
      );
      expect(response.body).toEqual((await read(app)).body);
      expect(savedPeople(familyId)).toEqual(['Luis', 'Ana', 'Hugo']);
    });

    it('lets anybody vote again, with the management link alone too', async () => {
      const voterList = familyOf(voter('Ana'), voter('Hugo'));

      const sent = choose(appWith({ voterList }), null, 'Hugo', 'Ana');
      const response = await sent.set('X-Management-Token', token);

      expect(response.status).toBe(200);
      expect(listIn(response)).toBeUndefined();
    });

    it('keeps the link of whoever is on both lists, and whether it was sent', async () => {
      const voterList = familyOf(voter('Ana'), voter('Hugo', { linkSent: true }));

      const response = await signed(choose(appWith({ voterList }), padelId, 'Ana', 'Hugo'));

      const [eva, hugo] = listIn(response)!.people;
      expect(namesIn(response)).toEqual(['Eva', 'hugo']);
      expect(hugo).toEqual({ ...voter('Hugo', { linkSent: true }), name: 'hugo' });
      expect(eva!.linkSent).toBe(false);
    });

    it('is the same sent again, whatever has happened since: no answer may have come', async () => {
      const voterList = familyOf(
        voter('Ana', { voted: true }),
        voter('Hugo', { linkSent: true }),
        voter('Luis'),
      );
      const events: [Partial<StoredManagedEvent>, string?][] = [
        [{ voterList }],
        [{ voterList, votes: [vote] }],
        [{ voterList }, afterDeadline],
        [{ voterList, ...confirmed }],
      ];
      for (const [event, now] of events) {
        const response = await signed(choose(appWith(event, now), familyId));

        expect(response.status).toBe(200);
        expect(listIn(response)).toEqual(voterList);
      }
    });

    it('is the same sent again to let anybody vote', async () => {
      const response = await signed(choose(appWith({ votes: [vote] }), null, 'Ana'));

      expect(response.status).toBe(200);
      expect(listIn(response)).toBeUndefined();
    });

    it('brings the people and the name the same list has now', async () => {
      const voterList = familyOf(voter('Ana'), voter('Hugo'), voter('Luis'));
      savedLists[0] = { ...savedLists[0]!, people: people('Ana', 'Hugo', 'Eva') };
      const other = await signed(choose(appWith({ voterList }), familyId, 'Ana', 'Hugo', 'Luis'));
      savedLists[0] = { ...savedLists[0], name: 'Los míos', people: people('Ana', 'Hugo', 'Luis') };
      const renamed = await signed(choose(appWith({ voterList }), familyId, 'Ana', 'Hugo', 'Luis'));

      expect(namesIn(other)).toEqual(['Ana', 'Eva', 'Hugo']);
      expect(listIn(renamed)).toEqual({ ...voterList, name: 'Los míos' });
    });

    it('takes a list with the same name and people as another one: who joins later goes to it', async () => {
      const voterList = familyOf(voter('Ana'), voter('Hugo'), voter('Luis'));
      savedLists[1] = { ...savedLists[0]!, id: padelId };

      const response = await signed(choose(appWith({ voterList }), padelId, 'Ana', 'Hugo', 'Luis'));

      expect(listIn(response)).toEqual({ ...voterList, id: padelId });
    });

    it('takes a list when only the organizer has voted', async () => {
      const response = await signed(
        choose(appWith({ votes: [vote], organizerVote: vote }), familyId),
      );

      expect(response.status).toBe(200);
      expect(namesIn(response)).toEqual(['Ana', 'Hugo', 'Luis']);
      expect((response.body as ManagedEvent).organizerVote).toEqual(vote);
    });

    it('refuses a list the session’s account does not keep with 409 LIST_NOT_FOUND', async () => {
      const app = appWith();

      await expectRefused(app, signed(choose(app, july6)), 409, 'LIST_NOT_FOUND');
      savedLists = [];
      const without = appWith();
      await expectRefused(without, signed(choose(without, familyId)), 409, 'LIST_NOT_FOUND');
    });

    it('refuses any list with the management link alone: no session, no lists', async () => {
      const app = appWith();
      const sent = choose(app, familyId).set('X-Management-Token', token);

      await expectRefused(app, sent, 409, 'LIST_NOT_FOUND');
    });

    it.each<VoterIdentity>(['anonymous', 'verified'])(
      'refuses a list for voters that are %s with 409 LIST_NOT_ALLOWED',
      async (voterIdentity) => {
        const app = appWith({ voterIdentity });

        await expectRefused(app, signed(choose(app, familyId)), 409, 'LIST_NOT_ALLOWED');
      },
    );

    it('refuses an event with a date, or closed, with 409', async () => {
      const decided = appWith(confirmed);
      await expectRefused(decided, signed(choose(decided, familyId)), 409, 'ALREADY_CONFIRMED');
      const closed = appWith({}, afterDeadline);
      await expectRefused(closed, signed(choose(closed, familyId)), 409, 'VOTING_CLOSED');
    });

    it('refuses once somebody other than the organizer has voted with 409 VOTES_EXIST', async () => {
      const voted = appWith({ votes: [vote] });
      await expectRefused(voted, signed(choose(voted, familyId)), 409, 'VOTES_EXIST');
      const both = appWith({ votes: [vote, { ...vote }], organizerVote: vote });
      await expectRefused(both, signed(choose(both, familyId)), 409, 'VOTES_EXIST');
    });

    it('refuses a page that shows other people with 409 VOTERS_CHANGED', async () => {
      const app = appWith({ voterList: familyOf(voter('Ana'), voter('Hugo')) });

      for (const shown of [[], ['Ana'], ['Ana', 'Luis']] as const) {
        const sent = signed(choose(app, padelId, ...shown));
        await expectRefused(app, sent, 409, 'VOTERS_CHANGED');
      }
      await expectRefused(app, signed(choose(app, null)), 409, 'VOTERS_CHANGED');
    });

    it.each<[string, string, Partial<StoredManagedEvent>, string?]>([
      ['LIST_NOT_FOUND', july6, { voterIdentity: 'verified' }],
      ['LIST_NOT_ALLOWED', padelId, { voterIdentity: 'verified', ...confirmed }],
      ['ALREADY_CONFIRMED', padelId, { ...confirmed, votes: [vote] }],
      ['VOTING_CLOSED', padelId, { votes: [vote] }, afterDeadline],
      ['VOTES_EXIST', padelId, { votes: [vote], voterList: familyOf(voter('Ana')) }],
    ])('says %s before any other refusal after it', async (code, listId, event, now) => {
      const app = appWith(event, now);

      await expectRefused(app, signed(choose(app, listId)), 409, code);
    });

    it('refuses a request that breaks the contract with 400', async () => {
      const app = appWith();
      const sent = signed(request(app).put('/api/events/k3Jd9/voters').send({ listId: familyId }));

      await expectRefused(app, sent, 400, 'VALIDATION_FAILED');
    });

    it.each(credentials)('refuses %s', async (_who, withThem, status, code) => {
      const app = appWith();

      await expectRefused(app, withThem(choose(app, familyId)), status, code);
    });

    it('refuses a cancelled event with 410 and its title', async () => {
      const response = await signed(
        request(appWith())
          .put('/api/events/c4nc3/voters')
          .send({ listId: null, replacesVoterIds: [] }),
      );

      expect(response.status).toBe(410);
      expect(response.body).toMatchObject({ error: { title: 'Café' } });
    });

    it('takes the three hundred people of the longest list, in place of as many', async () => {
      savedLists.push({ ownerId: 'ana', id: idOf.Ana, name: 'Club', people: many(300) });
      const app = appWith();
      const first = await signed(choose(app, idOf.Ana));

      const again = await signed(
        request(app)
          .put('/api/events/k3Jd9/voters')
          .send({ listId: familyId, replacesVoterIds: listIn(first)!.people.map(({ id }) => id) }),
      );

      expect(listIn(first)!.people).toHaveLength(300);
      expect(namesIn(again)).toEqual(['Ana', 'Hugo', 'Luis']);
    });
  });

  describe('PATCH /api/events/:id/voters', () => {
    const change = (
      app: App,
      {
        add = [],
        remove = [],
        listId = familyId,
      }: { add?: string[]; remove?: Somebody[]; listId?: string },
    ) =>
      request(app)
        .patch('/api/events/k3Jd9/voters')
        .send({ listId, add: people(...add), remove: remove.map((name) => idOf[name]) });

    const withFamily = (...voters: EventVoterList['people']) =>
      appWith({ voterList: familyOf(...voters) });

    it('adds who joins and takes out who leaves; the rest keep their links', async () => {
      const app = withFamily(voter('Ana', { linkSent: true }), voter('Hugo'), voter('Luis'));

      const response = await signed(change(app, { add: [' Eva '], remove: ['Hugo'] }));

      expect(response.status).toBe(200);
      const [ana, eva, luis] = listIn(response)!.people;
      expect(namesIn(response)).toEqual(['Ana', 'Eva', 'Luis']);
      expect([ana, luis]).toEqual([voter('Ana', { linkSent: true }), voter('Luis')]);
      expect(eva).toMatchObject({ token: testVoterTokens.of(eva!.id), linkSent: false });
      expect(response.body).toEqual((await read(app)).body);
    });

    it('adds who joins to the saved list too, which keeps who leaves', async () => {
      const app = withFamily(voter('Ana'), voter('Hugo'), voter('Luis'));

      await signed(change(app, { add: ['Eva'], remove: ['Hugo'] }));

      expect(savedPeople(familyId)).toEqual(['Luis', 'Ana', 'Hugo', 'Eva']);
      expect(savedPeople(padelId)).toEqual(['hugo', 'Eva']);
    });

    it('adds nobody twice, nor to the saved list whoever was there already', async () => {
      savedLists[0] = { ...savedLists[0]!, people: people('Ana') };
      const voterList = [voter('Ana'), voter('Hugo')] as const;
      const app = withFamily(...voterList);

      const response = await signed(change(app, { add: ['hugo', 'ANA'] }));

      expect(response.status).toBe(200);
      expect(listIn(response)).toEqual(familyOf(...voterList));
      expect(savedPeople(familyId)).toEqual(['Ana']);
    });

    it('is the same sent again: no answer may have come', async () => {
      const app = withFamily(voter('Ana'), voter('Hugo'));
      const sent = () => signed(change(app, { add: ['Eva'], remove: ['Hugo'] }));
      const first = await sent();

      const again = await sent();

      expect(again.status).toBe(200);
      expect(again.body).toEqual(first.body);
      expect(namesIn(again)).toEqual(['Ana', 'Eva']);
    });

    it('adds them to the event alone with its link, or when the saved list is of no such account', async () => {
      const withLink = withFamily(voter('Ana'));
      const linked = await change(withLink, { add: ['Eva'] }).set('X-Management-Token', token);
      const withOther = withFamily(voter('Ana'));
      const other = await signed(change(withOther, { add: ['Eva'] }), 'luis').set(
        'X-Management-Token',
        token,
      );

      expect([namesIn(linked), namesIn(other)]).toEqual([
        ['Ana', 'Eva'],
        ['Ana', 'Eva'],
      ]);
      expect(savedPeople(familyId)).toEqual(['Luis', 'Ana', 'Hugo']);
    });

    it('gives another link to whoever leaves and joins again under the same name', async () => {
      const app = withFamily(voter('Ana'), voter('Hugo', { linkSent: true }));

      const response = await signed(change(app, { add: ['Hugo'], remove: ['Hugo'] }));

      const hugo = listIn(response)!.people[1]!;
      expect(namesIn(response)).toEqual(['Ana', 'Hugo']);
      expect(hugo.id).not.toBe(idOf.Hugo);
      expect(hugo.linkSent).toBe(false);
    });

    it('adds to a list where nobody is left', async () => {
      const response = await signed(change(withFamily(), { add: ['Eva'] }));

      expect(namesIn(response)).toEqual(['Eva']);
    });

    it('takes three hundred who join in the place of as many, in any alphabet', async () => {
      const crowd = many(300).map(({ name }, index) => ({
        ...voter('Ana'),
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        name,
      }));
      const names = crowd.map((_, index) => `${index}`.padStart(3, '0') + '𠀀'.repeat(27));

      const response = await signed(
        request(withFamily(...crowd))
          .patch('/api/events/k3Jd9/voters')
          .send({ listId: familyId, add: people(...names), remove: crowd.map(({ id }) => id) }),
      );

      expect(response.status).toBe(200);
      expect(namesIn(response)).toEqual(names);
    });

    it('takes changes after somebody has voted', async () => {
      const voterList = familyOf(voter('Ana', { voted: true }), voter('Hugo'));
      const app = appWith({ voterList, votes: [vote] });

      const response = await signed(change(app, { add: ['Eva'], remove: ['Hugo'] }));

      expect(listIn(response)!.people[0]).toEqual(voter('Ana', { voted: true }));
      expect(namesIn(response)).toEqual(['Ana', 'Eva']);
    });

    it('refuses to take out whoever has voted with 409 VOTER_HAS_VOTED, changing nobody', async () => {
      const voterList = familyOf(voter('Ana', { voted: true }), voter('Hugo'));
      const app = appWith({ voterList, votes: [vote] });
      const sent = signed(change(app, { add: ['Eva'], remove: ['Hugo', 'Ana'] }));

      await expectRefused(app, sent, 409, 'VOTER_HAS_VOTED');
    });

    it('refuses to leave nobody, or more than three hundred, with 400', async () => {
      const app = withFamily(voter('Ana'));
      await expectRefused(app, signed(change(app, { remove: ['Ana'] })), 400, 'VALIDATION_FAILED');
      const names = many(300).map(({ name }) => name);
      const response = await signed(change(app, { add: names }));

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ error: { details: [{ code: 'TOO_MANY_PEOPLE' }] } });
      const inTheirPlace = await signed(change(app, { add: names, remove: ['Ana'] }));
      expect(listIn(inTheirPlace)!.people).toHaveLength(300);
    });

    it('refuses the names no voter can have with 400, each by its place', async () => {
      const app = withFamily(voter('Ana'));

      const response = await signed(change(app, { add: ['Eva', 'A', 'x'.repeat(31)] }));

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: {
          code: 'VALIDATION_FAILED',
          details: [
            { code: 'NAME_TOO_SHORT', index: 1 },
            { code: 'NAME_TOO_LONG', index: 2 },
          ],
        },
      });
      expect(namesIn(await read(app))).toEqual(['Ana']);
    });

    it('refuses an event with a date, or closed, with 409', async () => {
      const voterList = familyOf(voter('Ana'));
      const decided = appWith({ voterList, ...confirmed });
      const sent = (app: App) => signed(change(app, { add: ['Eva'] }));
      await expectRefused(decided, sent(decided), 409, 'ALREADY_CONFIRMED');
      const closed = appWith({ voterList }, afterDeadline);
      await expectRefused(closed, sent(closed), 409, 'VOTING_CLOSED');
    });

    it('refuses a page that shows another list, or one the event no longer has, with 409 VOTERS_CHANGED', async () => {
      const app = withFamily(voter('Ana'));
      const sent = signed(change(app, { add: ['Eva'], listId: padelId }));
      await expectRefused(app, sent, 409, 'VOTERS_CHANGED');
      const open = appWith();
      await expectRefused(open, signed(change(open, { add: ['Eva'] })), 409, 'VOTERS_CHANGED');
    });

    it.each<[string, string, Partial<StoredManagedEvent>, string?]>([
      ['ALREADY_CONFIRMED', padelId, confirmed],
      ['VOTING_CLOSED', padelId, {}, afterDeadline],
      ['VOTERS_CHANGED', padelId, {}],
      ['VOTER_HAS_VOTED', familyId, {}],
    ])('says %s before any other refusal after it', async (code, listId, event, now) => {
      const voterList = familyOf(voter('Ana', { voted: true }));
      const app = appWith({ voterList, votes: [vote], ...event }, now);

      await expectRefused(app, signed(change(app, { remove: ['Ana'], listId })), 409, code);
    });

    it('refuses a request that breaks the contract with 400', async () => {
      const app = withFamily(voter('Ana'));
      const sent = signed(
        request(app)
          .patch('/api/events/k3Jd9/voters')
          .send({ listId: familyId, add: ['Eva'] }),
      );

      await expectRefused(app, sent, 400, 'VALIDATION_FAILED');
    });

    it.each(credentials)('refuses %s', async (_who, withThem, status, code) => {
      const app = withFamily(voter('Ana'));

      await expectRefused(app, withThem(change(app, { add: ['Eva'] })), status, code);
    });
  });

  describe('PUT /api/events/:id/voters/:voterId/link-sent', () => {
    const mark = (app: App, voterId: string) =>
      request(app).put(`/api/events/k3Jd9/voters/${voterId}/link-sent`);

    it('marks the link of that person as sent, however many times it is said', async () => {
      const app = appWith({ voterList: familyOf(voter('Ana'), voter('Hugo')) });

      const first = await signed(mark(app, idOf.Hugo));
      const again = await mark(app, idOf.Hugo.toUpperCase()).set('X-Management-Token', token);

      expect(first.status).toBe(200);
      expect(listIn(first)).toEqual(familyOf(voter('Ana'), voter('Hugo', { linkSent: true })));
      expect(again.body).toEqual(first.body);
      expect(again.body).toEqual((await read(app)).body);
    });

    it('marks it once voting is closed too', async () => {
      const app = appWith({ voterList: familyOf(voter('Ana')) }, afterDeadline);

      const response = await signed(mark(app, idOf.Ana));

      expect(listIn(response)).toEqual(familyOf(voter('Ana', { linkSent: true })));
    });

    it('answers the event as it is when the person is no longer on its list', async () => {
      const voterList = familyOf(voter('Ana'));

      const gone = await signed(mark(appWith({ voterList }), idOf.Hugo));
      const without = await signed(mark(appWith(), idOf.Hugo));

      expect([gone.status, listIn(gone)]).toEqual([200, voterList]);
      expect([without.status, listIn(without)]).toEqual([200, undefined]);
    });

    it('refuses an ID that is none with 400', async () => {
      const app = appWith({ voterList: familyOf(voter('Ana')) });

      await expectRefused(app, signed(mark(app, 'Ana')), 400, 'VALIDATION_FAILED');
    });

    it.each(credentials)('refuses %s', async (_who, withThem, status, code) => {
      const app = appWith({ voterList: familyOf(voter('Ana')) });

      await expectRefused(app, withThem(mark(app, idOf.Ana)), status, code);
    });
  });
});
