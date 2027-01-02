import type { ManagedEvent } from '@qando/contracts/management';
import type { Option } from '@qando/contracts/public-events';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken } from '../../capability-token.js';
import {
  testDependencies,
  testSessionCookie,
  testTrustedOrigin,
  type TestManagedEvent,
} from '../../test/test-dependencies.js';
import type { ManagedEvents, StoredManagedEvent } from './managed-events.js';

const beforeDeadline = '2026-06-15T08:00:00Z';
const afterDeadline = '2026-07-02T08:00:00Z';
const token = 'Zx81aB2cD4eF6gH8iJ0kLm';

const option = (id: string, date: string): Option => ({
  id,
  dates: { kind: 'single', date },
  time: null,
});
const july6 = option('6a1e0c9b-1f4e-4b8e-9a51-0c1d2e3f4a06', '2026-07-06');
const july10 = option('0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c10', '2026-07-10');

const cena: StoredManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  closesAt: new Date('2026-07-01T21:59:59.999Z'),
  options: [july6, july10],
  confirmedOption: null,
  participationId: 'k3Jd9',
  resultsId: 'Qw7p2',
  voterIdentity: 'named',
  voterList: null,
  votes: [{ [july6.id]: 'unavailable', [july10.id]: 'available' }],
  organizerVote: null,
  emails: [],
};

const managed = (event: Partial<StoredManagedEvent> = {}): TestManagedEvent => ({
  status: 'found',
  managementTokenHash: hashCapabilityToken(token),
  ownerId: 'ana',
  event: { ...cena, ...event },
});

function appWith(event: TestManagedEvent = managed(), now = beforeDeadline) {
  return createApp(testDependencies({ managedEvents: { k3Jd9: event }, now: new Date(now) }));
}

type App = ReturnType<typeof appWith>;

const vote = (app: App, votes: object, managementToken = token) =>
  request(app)
    .put('/api/events/k3Jd9/vote')
    .set('X-Management-Token', managementToken)
    .send({ votes });

const eventIn = async (app: App) =>
  (await request(app).get('/api/events/k3Jd9').set('X-Management-Token', token))
    .body as ManagedEvent;

const both = { [july6.id]: 'preferred', [july10.id]: 'available' };

describe('PUT /api/events/:id/vote', () => {
  it('stores the organizer’s vote, counts it with the others and answers the event', async () => {
    const app = appWith();
    expect(await eventIn(app)).toMatchObject({ voters: 1, organizerVote: null });

    const response = await vote(app, both);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      title: 'Cena de verano',
      voterIdentity: 'named',
      voters: 2,
      organizerVote: both,
      recommendedOptionIds: [july10.id],
    });
    expect(await eventIn(app)).toEqual(response.body);
  });

  it('replaces the vote when it is sent again: the organizer has one', async () => {
    const app = appWith();
    await vote(app, both);
    const changed = { [july6.id]: 'unavailable', [july10.id]: 'preferred' };

    const response = await vote(app, changed);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ voters: 2, organizerVote: changed });
  });

  it('takes the vote of an anonymous event, without a name', async () => {
    const app = appWith(managed({ voterIdentity: 'anonymous', votes: [] }));

    const response = await vote(app, both);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ voters: 1, organizerVote: both });
  });

  it('takes the owner’s session in place of the token', async () => {
    const app = appWith();
    const send = (accountId: string) =>
      request(app)
        .put('/api/events/k3Jd9/vote')
        .set('Cookie', `${testSessionCookie}=${accountId}`)
        .set('Origin', testTrustedOrigin)
        .send({ votes: both });

    expect((await send('luis')).status).toBe(403);
    const response = await send('ana');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ organizerVote: both });
  });

  it('passes on the hash of the vote token the browser holds, and nothing without one', async () => {
    const dependencies = testDependencies({ managedEvents: { k3Jd9: managed() } });
    const { managedEvents } = dependencies;
    const held: (string | undefined)[] = [];
    const recording: ManagedEvents = {
      ...managedEvents,
      change: (work) =>
        managedEvents.change((change) =>
          work({
            ...change,
            vote: (organizer, cast, tokenHash) => {
              held.push(tokenHash);
              return change.vote(organizer, cast, tokenHash);
            },
          }),
        ),
    };
    const app = createApp({ ...dependencies, managedEvents: recording });
    const voteToken = 'Hd77aB2cD4eF6gH8iJ0kLm';

    await vote(app, both).set('X-Vote-Token', voteToken);
    await vote(app, both);

    expect(held).toEqual([hashCapabilityToken(voteToken), undefined]);
  });

  it('answers the event it has stored the vote in, though the credential is no longer good', async () => {
    const dependencies = testDependencies({ managedEvents: { k3Jd9: managed() } });
    const { managedEvents } = dependencies;
    let good = true;
    const losing: ManagedEvents = {
      ...managedEvents,
      access: (id, match) =>
        good ? managedEvents.access(id, match) : Promise.resolve({ status: 'not-managed' }),
      change: async (work) => {
        const done = await managedEvents.change(work);
        good = false;
        return done;
      },
    };

    const response = await vote(createApp({ ...dependencies, managedEvents: losing }), both);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ organizerVote: both });
  });

  it('refuses a token of another event with 403 and no credential with 401, storing nothing', async () => {
    const app = appWith();

    const other = await vote(app, both, 'Bq55aB2cD4eF6gH8iJ0kLm');
    const none = await request(app).put('/api/events/k3Jd9/vote').send({ votes: both });

    expect(other.status).toBe(403);
    expect(none.status).toBe(401);
    expect(await eventIn(app)).toMatchObject({ voters: 1, organizerVote: null });
  });

  it('refuses an option left out or two preferred with 400, saying which', async () => {
    const app = appWith();

    const missing = await vote(app, { [july6.id]: 'available' });
    const several = await vote(app, { [july6.id]: 'preferred', [july10.id]: 'preferred' });

    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The vote was rejected',
        details: [{ code: 'OPTION_MISSING', optionId: july10.id }],
      },
    });
    expect(several.status).toBe(400);
    expect(several.body).toMatchObject({
      error: { details: [{ code: 'SEVERAL_PREFERRED', optionIds: [july6.id, july10.id] }] },
    });
    expect(await eventIn(app)).toMatchObject({ voters: 1, organizerVote: null });
  });

  it('refuses a body that breaks the contract with 400', async () => {
    const response = await vote(appWith(), { [july6.id]: 'maybe' });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: { code: 'VALIDATION_FAILED', details: [{ code: 'INVALID_FIELD', in: 'body' }] },
    });
  });

  it('refuses a vote for options replaced since the page loaded with 409', async () => {
    const response = await vote(appWith(), {
      '9d3e1a2b-4c5d-4e6f-8a7b-1c2d3e4f5a6b': 'available',
    });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ error: { code: 'OPTIONS_CHANGED' } });
  });

  it('refuses a vote once voting has closed or a date is confirmed with 409, before its answers', async () => {
    const closed = await vote(appWith(managed(), afterDeadline), {});
    const confirmed = await vote(
      appWith(managed({ state: 'confirmed', confirmedOption: july10 })),
      {},
    );

    expect(closed.status).toBe(409);
    expect(closed.body).toMatchObject({ error: { code: 'VOTING_CLOSED' } });
    expect(confirmed.status).toBe(409);
    expect(confirmed.body).toMatchObject({ error: { code: 'ALREADY_CONFIRMED' } });
  });

  it('refuses a cancelled event with 410 and its title', async () => {
    const response = await vote(appWith({ status: 'cancelled', title: 'Cena de verano' }), both);

    expect(response.status).toBe(410);
    expect(response.body).toMatchObject({
      error: { code: 'EVENT_CANCELLED', title: 'Cena de verano' },
    });
  });
});

describe('PUT /api/events/:id/options with the organizer’s vote', () => {
  const july11 = { dates: { kind: 'single', date: '2026-07-11' }, time: null };
  const replace = (app: App, more: object = {}) =>
    request(app)
      .put('/api/events/k3Jd9/options')
      .set('X-Management-Token', token)
      .send({ options: [july11], replacesOptionIds: [july6.id, july10.id], ...more });

  it('replaces them while it is the only vote and the request lets it go, deleting it', async () => {
    const app = appWith(managed({ votes: [] }));
    await vote(app, both);

    const response = await replace(app, { deletesVote: true });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ options: [july11], voters: 0, organizerVote: null });
  });

  it('keeps them with 409 VOTES_EXIST when the request does not know of the vote', async () => {
    const app = appWith(managed({ votes: [] }));
    await vote(app, both);

    const response = await replace(app);

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ error: { code: 'VOTES_EXIST' } });
    expect(await eventIn(app)).toMatchObject({ options: [july6, july10], organizerVote: both });
  });

  it('keeps them with 409 VOTES_EXIST once somebody else has voted, whatever the request says', async () => {
    const app = appWith();
    await vote(app, both);

    const response = await replace(app, { deletesVote: true });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ error: { code: 'VOTES_EXIST' } });
    expect(await eventIn(app)).toMatchObject({ voters: 2, organizerVote: both });
  });
});
