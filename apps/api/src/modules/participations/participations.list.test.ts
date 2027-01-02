import type { Option, VoteCast } from '@qando/contracts/public-events';
import type { VoteState } from '@qando/domain';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken } from '../../capability-token.js';
import {
  testDependencies,
  type TestParticipation,
  type TestVoter,
} from '../../test/test-dependencies.js';
import type { StoredPublicEvent } from '../public-events/public-events.js';
import type { ListBallot } from './participations.js';

const july6 = '0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c11';
const july10 = '5d1e8a90-7c3b-4e2f-8a61-2b9c0d4e6f73';
const option = (id: string, date: string): Option => ({
  id,
  dates: { kind: 'single', date },
  time: null,
});

const cena: StoredPublicEvent = {
  title: 'Cena de verano',
  organizerName: 'Pietro',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  voterIdentity: 'named',
  hasVoterList: true,
  state: 'open',
  closesAt: new Date('2026-07-01T21:59:59.999Z'),
  options: [option(july6, '2026-07-06'), option(july10, '2026-07-10')],
  confirmedOption: null,
};

const ana: TestVoter = {
  id: 'ana-of-cena',
  eventId: 'cena',
  name: 'Ana',
  token: 'kQ7vZ2xT9bLm4Np0Rs8wYA',
};
const hugo: TestVoter = {
  id: 'hugo-of-cena',
  eventId: 'cena',
  name: 'Hugo',
  token: 'Zx81pQ0aLm3Nv7Rt5Ws2Yb',
};
const luisOfViaje: TestVoter = {
  id: 'luis-of-viaje',
  eventId: 'viaje',
  name: 'Luis',
  token: 'b3Hn6Qw9Et2Ry5Ui8Op1As',
};
const nobodysToken = 'mM4nB7vC1xZ0lK9jH6gF3d';
const pietrosToken = 'qW2eR5tY8uI1oP4aS7dF0g';

const votes: Record<string, VoteState> = { [july6]: 'available', [july10]: 'preferred' };
const otherVotes: Record<string, VoteState> = { [july6]: 'unavailable', [july10]: 'available' };

const pietrosVote: TestParticipation = {
  id: 'vote-of-the-organizer',
  eventId: 'cena',
  name: 'Pietro',
  tokenHash: hashCapabilityToken(pietrosToken),
  votes,
};

interface Setup {
  readonly event?: StoredPublicEvent;
  readonly stored?: readonly TestParticipation[];
  readonly now?: string;
  readonly change?: (ballot: ListBallot) => Partial<ListBallot>;
}

function setUp({
  event = cena,
  stored = [],
  now = '2026-06-15T08:00:00Z',
  change = () => ({}),
}: Setup = {}) {
  const participations = [...stored];
  const base = testDependencies({
    publicEvents: {
      cena: { status: 'found', event },
      viaje: { status: 'found', event: { ...cena, title: 'Viaje' } },
    },
    participations,
    voters: [ana, hugo, luisOfViaje],
    now: new Date(now),
  });
  const app = createApp({
    ...base,
    participations: {
      transaction: (work) =>
        base.participations.transaction((ballot) => work({ ...ballot, ...change(ballot) })),
    },
  });
  const path = '/api/public/events/cena/participations';
  return {
    participations,
    cast: (token: string, body: object) =>
      request(app).post(path).set('X-Vote-Token', token).send(body),
    read: (token: string) => request(app).get(`${path}/mine`).set('X-Vote-Token', token),
    edit: (token: string, body: object) =>
      request(app).put(`${path}/mine`).set('X-Vote-Token', token).send(body),
  };
}

const anasVote: TestParticipation = {
  id: 'vote-of-ana',
  eventId: 'cena',
  name: 'Ana',
  voterId: ana.id,
  votes,
};

const errorOf = (response: { body: unknown }) =>
  (response.body as { error: { code: string; details: unknown[] } }).error;

describe('casting a vote in an event with a list of who votes', () => {
  it.each([
    ['another name', { name: 'Hugo', votes }],
    ['a name that is none', { name: '', votes }],
    ['no name', { votes }],
  ])('stores it as of whoever the link is of, sent with %s', async (_case, body) => {
    const { participations, cast } = setUp();

    const response = await cast(ana.token, body);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ participationId: participations[0]?.id });
    expect(participations).toEqual([
      {
        id: (response.body as VoteCast).participationId,
        eventId: 'cena',
        voterId: ana.id,
        name: 'Ana',
        votes,
      },
    ]);
  });

  it.each([
    ['nobody', nobodysToken],
    ['somebody on the list of another event', luisOfViaje.token],
  ])('takes no vote with the token of %s, and says why', async (_whose, token) => {
    const { participations, cast } = setUp();

    const response = await cast(token, { name: 'Ana', votes });

    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('NOT_ON_THE_LIST');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(participations).toEqual([]);
  });

  it('says so, before what is wrong with the vote', async () => {
    const { cast } = setUp();

    const response = await cast(nobodysToken, { votes: {} });

    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('NOT_ON_THE_LIST');
  });

  it('says that voting has closed, once it has, to whoever is not on the list too', async () => {
    const { cast } = setUp({ now: '2026-07-02T08:00:00Z' });

    const response = await cast(nobodysToken, { votes });

    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('VOTING_CLOSED');
  });

  it('takes none with the token of a vote of another event, for the same reason', async () => {
    const elsewhere = { ...pietrosVote, eventId: 'viaje' };
    const { participations, cast } = setUp({ stored: [elsewhere] });

    const response = await cast(pietrosToken, { name: 'Pietro', votes });

    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('NOT_ON_THE_LIST');
    expect(participations).toEqual([elsewhere]);
  });

  it.each([
    ['while it is open', '2026-06-15T08:00:00Z'],
    ['also once voting has closed', '2026-07-02T08:00:00Z'],
  ])('keeps one vote for each person, the first one sent, %s', async (_when, now) => {
    const { participations, cast } = setUp({ stored: [anasVote], now });

    const response = await cast(ana.token, { votes: otherVotes });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ participationId: anasVote.id, repeated: true });
    expect(participations).toEqual([anasVote]);
  });

  it('answers the vote that another of their devices has stored meanwhile', async () => {
    let looks = 0;
    const { participations, cast } = setUp({
      stored: [anasVote],
      change: (ballot) => ({
        voter: async (eventId, token) => {
          const voter = await ballot.voter(eventId, token);
          looks += 1;
          return looks === 1 && voter ? { ...voter, participation: undefined } : voter;
        },
      }),
    });

    const response = await cast(ana.token, { votes: otherVotes });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ participationId: anasVote.id, repeated: true });
    expect(participations).toEqual([anasVote]);
  });

  it('takes none once voting has closed', async () => {
    const { participations, cast } = setUp({ now: '2026-07-02T08:00:00Z' });

    const response = await cast(ana.token, { votes });

    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('VOTING_CLOSED');
    expect(participations).toEqual([]);
  });

  it('takes none that leaves an option unanswered', async () => {
    const { participations, cast } = setUp();

    const response = await cast(ana.token, { votes: { [july6]: 'available' } });

    expect(response.status).toBe(400);
    expect(errorOf(response).details).toEqual([{ code: 'OPTION_MISSING', optionId: july10 }]);
    expect(participations).toEqual([]);
  });

  it('answers the organizer’s own vote, in no list, to the browser that holds its token', async () => {
    const { participations, cast } = setUp({ stored: [pietrosVote] });

    const response = await cast(pietrosToken, { name: 'Pietro', votes: otherVotes });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ participationId: pietrosVote.id, repeated: true });
    expect(participations).toEqual([pietrosVote]);
  });
});

describe('reading a vote of an event with a list of who votes', () => {
  it('answers the vote of whoever the link is of', async () => {
    const { read } = setUp({ stored: [pietrosVote, anasVote] });

    const response = await read(ana.token);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Ana', votes });
  });

  it.each([
    ['while it is open', '2026-06-15T08:00:00Z'],
    ['also once voting has closed', '2026-07-02T08:00:00Z'],
  ])('answers the name of whoever has not voted, and no vote, %s', async (_when, now) => {
    const { read } = setUp({ stored: [anasVote], now });

    const response = await read(hugo.token);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Hugo', votes: null });
  });

  it.each([
    ['nobody', nobodysToken],
    ['somebody on the list of another event', luisOfViaje.token],
  ])('answers 403 to the token of %s', async (_whose, token) => {
    const { read } = setUp({ stored: [anasVote] });

    const response = await read(token);

    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('FORBIDDEN');
  });

  it('answers the organizer’s own vote to the browser that holds its token', async () => {
    const { read } = setUp({ stored: [pietrosVote] });

    const response = await read(pietrosToken);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Pietro', votes });
  });
});

describe('editing a vote of an event with a list of who votes', () => {
  it.each([
    ['another name', { name: 'Hugo', votes: otherVotes }],
    ['no name', { votes: otherVotes }],
  ])('replaces the answers and keeps the name of the list, sent with %s', async (_case, body) => {
    const { participations, edit } = setUp({ stored: [anasVote] });

    const response = await edit(ana.token, body);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Ana', votes: otherVotes });
    expect(participations).toEqual([{ ...anasVote, votes: otherVotes }]);
  });

  it('leaves the vote as it was once voting has closed', async () => {
    const { participations, edit } = setUp({ stored: [anasVote], now: '2026-07-02T08:00:00Z' });

    const response = await edit(ana.token, { votes: otherVotes });

    expect(response.status).toBe(409);
    expect(errorOf(response).code).toBe('VOTING_CLOSED');
    expect(participations).toEqual([anasVote]);
  });

  it('answers 403 to whoever has not voted, and stores nothing', async () => {
    const { participations, edit } = setUp();

    const response = await edit(ana.token, { votes });

    expect(response.status).toBe(403);
    expect(errorOf(response).code).toBe('FORBIDDEN');
    expect(participations).toEqual([]);
  });

  it('replaces the organizer’s own vote, name included, from the browser that holds its token', async () => {
    const { participations, edit } = setUp({ stored: [pietrosVote] });

    const response = await edit(pietrosToken, { name: 'Pietro D.', votes: otherVotes });

    expect(response.status).toBe(200);
    expect(participations).toEqual([{ ...pietrosVote, name: 'Pietro D.', votes: otherVotes }]);
  });
});

describe('a token of an event without a list', () => {
  it('holds the vote cast with it alone, though it is of somebody on a list', async () => {
    const event = { ...cena, hasVoterList: undefined };
    const { read, cast } = setUp({ event });

    expect((await read(ana.token)).status).toBe(403);
    const response = await cast(ana.token, { votes });
    expect(errorOf(response).details).toEqual([{ code: 'NAME_TOO_SHORT' }]);
  });
});
