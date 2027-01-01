import { randomBytes } from 'node:crypto';
import type { Option, VoterIdentity } from '@qando/contracts/public-events';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import type { Sessions } from '../../http/session.js';
import { hashCapabilityToken } from '../../capability-token.js';
import { movingClock } from '../../test/moving-clock.js';
import {
  testDependencies,
  testSessionCookie,
  testSessions,
  testTrustedOrigin,
  type TestEmailProof,
  type TestParticipation,
} from '../../test/test-dependencies.js';
import type { CodeDelivery } from '../auth/code-sending.js';
import type { CodeRefusal } from '../auth/sign-in.js';
import type { PublicEventLookup, StoredPublicEvent } from '../public-events/public-events.js';
import type { Ballot, StoredParticipation } from './participations.js';
import type { VoterCodes } from './voter-email.js';

const july6Id = '0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c11';
const july10Id = '5d1e8a90-7c3b-4e2f-8a61-2b9c0d4e6f73';
const option = (id: string, date: string): Option => ({
  id,
  dates: { kind: 'single', date },
  time: null,
});

const cena = (voterIdentity: VoterIdentity = 'verified'): StoredPublicEvent => ({
  title: 'Cena de verano',
  organizerName: 'Ana',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  voterIdentity,
  state: 'open',
  closesAt: new Date('2026-07-01T21:59:59.999Z'),
  options: [option(july6Id, '2026-07-06'), option(july10Id, '2026-07-10')],
  confirmedOption: null,
});

const found = (event: StoredPublicEvent): PublicEventLookup => ({ status: 'found', event });
const eva = 'eva@example.com';
const token = () => randomBytes(16).toString('base64url');
const evasVote = { name: 'Eva', votes: { [july6Id]: 'available', [july10Id]: 'preferred' } };
const right = '482915';
const errorOf = (response: request.Response) =>
  (response.body as { error: { code: string; attemptsLeft?: number; details: unknown[] } }).error;

interface Circumstances {
  readonly events?: Record<string, PublicEventLookup>;
  readonly delivery?: () => CodeDelivery;
  readonly refusal?: CodeRefusal;
  readonly now?: () => Date;
  readonly sessions?: Sessions;
  /** What another request changes once the first look at the event is over. */
  readonly meanwhile?: Partial<Ballot>;
}

function setUp({
  events = { cena: found(cena()), viaje: found(cena()), nombres: found(cena('named')) },
  delivery = () => 'sent',
  refusal,
  now = () => new Date('2026-06-15T08:00:00Z'),
  sessions = testSessions,
  meanwhile = {},
}: Circumstances = {}) {
  const participations: TestParticipation[] = [];
  const emailProofs: TestEmailProof[] = [];
  const sent: { voter: string; email: string }[] = [];
  const tried: { voter: string; code: string }[] = [];
  const dependencies = testDependencies({ publicEvents: events, participations, emailProofs });
  const voterCodes: VoterCodes = {
    send: (voter, email) => {
      sent.push({ voter, email });
      return Promise.resolve(delivery());
    },
    redeem: (voter, work) =>
      dependencies.participations.transaction((ballot) =>
        work({ ...ballot, ...meanwhile }, (code) => {
          tried.push({ voter, code });
          return Promise.resolve(refusal);
        }),
      ),
  };
  const app = createApp({ ...dependencies, voterCodes, now, sessions });

  const post = (path: string, ip = '1.1.1.1') =>
    request(app)
      .post(`/api/public/events/${path}`)
      .set('Origin', testTrustedOrigin)
      .set('X-Forwarded-For', ip);
  const sendCode = (body: object = { email: eva }, event = 'cena', ip?: string) =>
    post(`${event}/voter-code`, ip).send(body);
  const confirm = (
    voteToken: string,
    body: object = { email: eva, code: right },
    event = 'cena',
    ip?: string,
  ) => post(`${event}/voter-email`, ip).set('X-Vote-Token', voteToken).send(body);
  const cast = (voteToken: string, body: object = evasVote, event = 'cena') =>
    post(`${event}/participations`).set('X-Vote-Token', voteToken).send(body);
  const mine = (voteToken: string, event = 'cena') =>
    request(app)
      .get(`/api/public/events/${event}/participations/mine`)
      .set('X-Vote-Token', voteToken);
  const edit = (voteToken: string, body: object, event = 'cena') =>
    request(app)
      .put(`/api/public/events/${event}/participations/mine`)
      .set('X-Vote-Token', voteToken)
      .send(body);
  const accountVote = (account?: string, event = 'cena') => {
    const asked = request(app).get(`/api/public/events/${event}/account-vote`);
    return account === undefined ? asked : asked.set('Cookie', `${testSessionCookie}=${account}`);
  };
  return {
    app,
    participations,
    emailProofs,
    sent,
    tried,
    sendCode,
    confirm,
    cast,
    mine,
    edit,
    accountVote,
  };
}

/** An address may send 60 requests a minute to the pages of an event, whatever they ask. */
async function acrossMinutes(times: number, send: () => Promise<number>): Promise<number[]> {
  vi.useFakeTimers({ toFake: ['Date'] });
  const statuses: number[] = [];
  for (let sent = 0; sent < times; sent += 1) {
    if (sent % 50 === 0) vi.setSystemTime(Date.now() + 60_000);
    statuses.push(await send());
  }
  vi.setSystemTime(Date.now() + 60_000);
  return statuses;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /api/public/events/:id/voter-code', () => {
  it('sends a code to the email, in lower case, and says when a new one may be asked for', async () => {
    const { sendCode, sent } = setUp();

    const response = await sendCode({ email: ' Eva@Example.com ' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ sent: true, resendAfterSeconds: 30 });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(sent.map(({ email }) => email)).toEqual([eva]);
  });

  it('knows the voter by the event and the email, without the email in it', async () => {
    const { sendCode, sent } = setUp();

    await sendCode({ email: eva }, 'cena');
    await sendCode({ email: 'luis@example.com' }, 'cena');
    await sendCode({ email: 'mar@example.com' }, 'viaje');
    await sendCode({ email: 'mar@example.com' }, 'cena');

    // The second code of an email is refused for 30 seconds, whatever the event.
    expect(new Set(sent.map(({ voter }) => voter)).size).toBe(3);
    expect(sent.map(({ voter }) => voter).join()).not.toContain('eva');
  });

  it('sends none for an event that asks for no email, like for no event', async () => {
    const { sendCode, sent } = setUp();

    for (const event of ['nombres', 'none']) {
      const response = await sendCode({ email: eva }, event);
      expect(response.status).toBe(404);
      expect(errorOf(response).code).toBe('NOT_FOUND');
    }
    expect(sent).toEqual([]);
  });

  it('sends none once voting has closed, or the event was cancelled', async () => {
    const { sendCode, sent } = setUp({
      events: {
        cena: found({ ...cena(), state: 'closed' }),
        viaje: { status: 'cancelled', title: 'Viaje' },
      },
    });

    const closed = await sendCode({ email: eva }, 'cena');
    const cancelled = await sendCode({ email: eva }, 'viaje');

    expect([closed.status, errorOf(closed).code]).toEqual([409, 'VOTING_CLOSED']);
    expect(cancelled.status).toBe(410);
    expect(errorOf(cancelled)).toMatchObject({ code: 'EVENT_CANCELLED', title: 'Viaje' });
    expect(sent).toEqual([]);
  });

  it('refuses a body that is not an email, and a page of another site', async () => {
    const { app, sendCode, sent } = setUp();

    const broken = await sendCode({ email: 'eva' });
    const foreign = await request(app)
      .post('/api/public/events/cena/voter-code')
      .set('Origin', 'https://elsewhere.test')
      .send({ email: eva });

    expect(broken.status).toBe(400);
    expect(errorOf(broken).details).toEqual([
      { code: 'INVALID_FIELD', in: 'body', path: ['email'] },
    ]);
    expect(foreign.status).toBe(403);
    expect(sent).toEqual([]);
  });

  it('reads no body larger than an email needs, here nor to confirm it', async () => {
    const { app, sent, tried } = setUp();
    const long = (body: object) => JSON.stringify(body) + ' '.repeat(2048);
    const statusOf = async (path: string, body: object) =>
      (
        await request(app)
          .post(`/api/public/events/cena/${path}`)
          .set('Origin', testTrustedOrigin)
          .set('X-Vote-Token', token())
          .type('json')
          .send(long(body))
      ).status;

    expect(await statusOf('voter-code', { email: eva })).toBe(400);
    expect(await statusOf('voter-email', { email: eva, code: right })).toBe(400);
    expect([...sent, ...tried]).toEqual([]);
  });

  it('answers 502 when the email was not taken, and lets another code be asked for at once', async () => {
    let delivery: CodeDelivery = 'not-delivered';
    const { sendCode } = setUp({ delivery: () => delivery });

    const failed = await sendCode();
    delivery = 'sent';
    const again = await sendCode();

    expect([failed.status, errorOf(failed).code]).toEqual([502, 'CODE_NOT_DELIVERED']);
    expect(again.status).toBe(200);
  });

  it('sends a code to one email every 30 seconds and 5 an hour, whatever the event', async () => {
    const clock = movingClock();
    const { sendCode, sent } = setUp({ now: clock.now });

    await sendCode({ email: eva }, 'cena');
    const soon = await sendCode({ email: eva }, 'viaje');
    expect(soon.status).toBe(429);
    expect(soon.headers['retry-after']).toBe('30');
    for (let more = 0; more < 4; more += 1) {
      clock.advance(30_000);
      expect((await sendCode({ email: eva }, 'cena')).status).toBe(200);
    }
    clock.advance(30_000);

    expect((await sendCode({ email: eva }, 'cena')).status).toBe(429);
    expect(sent).toHaveLength(5);
  });

  it('counts the codes of one mailbox together, however its email is written', async () => {
    const { sendCode, sent } = setUp();
    await sendCode({ email: eva });

    const another = await sendCode({ email: 'eva+cena@example.com' });

    expect(another.status).toBe(429);
    expect(sent).toHaveLength(1);
  });

  it('sends the code to the email as it was written', async () => {
    const { sendCode, sent } = setUp();

    await sendCode({ email: 'eva+cena@example.com' });

    expect(sent.map(({ email }) => email)).toEqual(['eva+cena@example.com']);
  });

  it('answers 100 requests an hour from one address, whatever the email', async () => {
    const { sendCode } = setUp();
    let asked = 0;
    const statusOf = async (ip?: string) =>
      (await sendCode({ email: `voter${(asked += 1)}@example.com` }, 'cena', ip)).status;

    const statuses = await acrossMinutes(100, statusOf);

    expect(statuses.every((status) => status === 200)).toBe(true);
    expect(await statusOf()).toBe(429);
    expect(await statusOf('2.2.2.2')).toBe(200);
  });
});

describe('POST /api/public/events/:id/voter-email', () => {
  it('confirms the email with its code: the token may then vote', async () => {
    const { confirm, cast, sendCode, sent, tried, participations } = setUp();
    const phone = token();
    await sendCode();

    const response = await confirm(phone);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ vote: null });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(tried).toEqual([{ voter: sent[0]?.voter, code: right }]);
    expect((await cast(phone)).status).toBe(201);
    expect(participations).toMatchObject([
      { name: 'Eva', tokenHash: hashCapabilityToken(phone), emailFingerprint: sent[0]?.voter },
    ]);
  });

  it('finds the vote of the email from another device, to read it and edit it', async () => {
    const { confirm, cast, mine, edit, participations } = setUp();
    const [phone, laptop] = [token(), token()];
    await confirm(phone);
    await cast(phone);

    const response = await confirm(laptop);

    expect(response.body).toEqual({ vote: evasVote });
    expect((await mine(laptop)).body).toEqual(evasVote);
    const edited = { name: 'Eva', votes: { [july6Id]: 'unavailable', [july10Id]: 'available' } };
    expect((await edit(laptop, edited)).status).toBe(200);
    expect((await mine(phone)).body).toEqual(edited);
    expect(participations).toHaveLength(1);
  });

  it('answers the same to a token that has confirmed the email, without trying the code', async () => {
    const { confirm, tried } = setUp();
    const phone = token();
    await confirm(phone);

    const again = await confirm(phone);

    expect([again.status, again.body]).toEqual([200, { vote: null }]);
    expect(tried).toHaveLength(1);
  });

  it('refuses a token that confirmed another email, without trying the code', async () => {
    const { confirm, tried, emailProofs } = setUp();
    const phone = token();
    await confirm(phone);

    const response = await confirm(phone, { email: 'luis@example.com', code: right });

    expect(response.status).toBe(400);
    expect(errorOf(response)).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ code: 'VOTE_TOKEN_TAKEN' }],
    });
    expect(tried).toHaveLength(1);
    expect(emailProofs).toHaveLength(1);
  });

  it('refuses a token that confirmed an email of another event', async () => {
    const { confirm, emailProofs, tried } = setUp();
    const phone = token();
    await confirm(phone, undefined, 'viaje');

    const response = await confirm(phone);

    expect(errorOf(response).details).toEqual([{ code: 'VOTE_TOKEN_TAKEN' }]);
    expect(tried).toHaveLength(1);
    expect(emailProofs.map(({ eventId }) => eventId)).toEqual(['viaje']);
  });

  it.each([
    [
      { status: 'wrong-code', attemptsLeft: 3 },
      { code: 'WRONG_CODE', attemptsLeft: 3 },
    ],
    [{ status: 'expired' }, { code: 'CODE_EXPIRED' }],
    [{ status: 'too-many-attempts' }, { code: 'TOO_MANY_ATTEMPTS' }],
  ] as const)('tells a code refused as $status, confirming nothing', async (refusal, error) => {
    const { confirm, emailProofs } = setUp({ refusal });

    const response = await confirm(token());

    expect(response.status).toBe(400);
    expect(errorOf(response)).toMatchObject(error);
    expect(emailProofs).toEqual([]);
  });

  it('takes the session of the email in place of a code', async () => {
    const { confirm, cast, tried } = setUp();
    const phone = token();

    const response = await confirm(phone, { email: eva }).set('Cookie', `${testSessionCookie}=eva`);

    expect([response.status, response.body]).toEqual([200, { vote: null }]);
    expect(tried).toEqual([]);
    expect((await cast(phone)).status).toBe(201);
  });

  it('sends back the cookie of a session renewed as it is read', async () => {
    const renewed = 'session=later; Path=/';
    const { confirm } = setUp({
      sessions: {
        ...testSessions,
        read: async (headers) => ({
          ...(await testSessions.read(headers)),
          renewedCookies: [renewed],
        }),
      },
    });

    const response = await confirm(token(), { email: eva }).set(
      'Cookie',
      `${testSessionCookie}=eva`,
    );

    expect(response.get('Set-Cookie')).toEqual([renewed]);
  });

  it.each([
    ['nobody signed in', undefined],
    ['somebody else signed in', `${testSessionCookie}=luis`],
    ['a session that has ended', `${testSessionCookie}=ended`],
  ])('asks for the code with %s', async (_case, cookie) => {
    const { confirm, emailProofs } = setUp();
    const sending = confirm(token(), { email: eva });

    const response = await (cookie === undefined ? sending : sending.set('Cookie', cookie));

    expect([response.status, errorOf(response).code]).toEqual([401, 'UNAUTHENTICATED']);
    expect(emailProofs).toEqual([]);
  });

  it('refuses a page of another site, which would vote with the session of its visitor', async () => {
    const { app, emailProofs } = setUp();

    const response = await request(app)
      .post('/api/public/events/cena/voter-email')
      .set('Origin', 'https://elsewhere.test')
      .set('Cookie', `${testSessionCookie}=eva`)
      .set('X-Vote-Token', token())
      .send({ email: eva });

    expect(response.status).toBe(403);
    expect(emailProofs).toEqual([]);
  });

  it('confirms nothing for an event that asks for no email, for none or for a cancelled one', async () => {
    const { confirm, tried } = setUp({
      events: { nombres: found(cena('named')), viaje: { status: 'cancelled', title: 'Viaje' } },
    });

    expect((await confirm(token(), undefined, 'nombres')).status).toBe(404);
    expect((await confirm(token(), undefined, 'none')).status).toBe(404);
    expect((await confirm(token(), undefined, 'viaje')).status).toBe(410);
    expect(tried).toEqual([]);
  });

  it('confirms nothing when the event is cancelled as the code is tried', async () => {
    const { confirm, emailProofs } = setUp({
      meanwhile: { event: () => Promise.resolve({ status: 'cancelled', title: 'Cena' }) },
    });

    const response = await confirm(token());

    expect([response.status, errorOf(response).code]).toEqual([410, 'EVENT_CANCELLED']);
    expect(emailProofs).toEqual([]);
  });

  it('refuses a token that cast a vote in another event, without trying the code', async () => {
    const { cast, confirm, tried, emailProofs } = setUp();
    const phone = token();
    await cast(phone, evasVote, 'nombres');

    const response = await confirm(phone);

    expect(errorOf(response).details).toEqual([{ code: 'VOTE_TOKEN_TAKEN' }]);
    expect(tried).toEqual([]);
    expect(emailProofs).toEqual([]);
  });

  it('answers the vote to a token that voted here and confirms again', async () => {
    const { cast, confirm } = setUp();
    const phone = token();
    await confirm(phone);
    await cast(phone, evasVote);

    const response = await confirm(phone);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ vote: evasVote });
  });

  it('refuses a token that confirmed the email and then voted in another event', async () => {
    const { cast, confirm } = setUp();
    const phone = token();
    await confirm(phone);
    await cast(phone, evasVote, 'nombres');

    expect(errorOf(await confirm(phone)).details).toEqual([{ code: 'VOTE_TOKEN_TAKEN' }]);
  });

  it('refuses a token that confirms another email as the code is tried', async () => {
    const { confirm } = setUp({ meanwhile: { confirmEmail: () => Promise.resolve(false) } });

    expect(errorOf(await confirm(token())).details).toEqual([{ code: 'VOTE_TOKEN_TAKEN' }]);
  });

  it('names what breaks the contract', async () => {
    const { confirm } = setUp();

    const response = await confirm('short', { email: eva, code: '48' });

    expect(response.status).toBe(400);
    expect(errorOf(response).details).toEqual([
      { code: 'INVALID_FIELD', in: 'header', path: ['x-vote-token'] },
      { code: 'INVALID_FIELD', in: 'body', path: ['code'] },
    ]);
  });
});

describe('the tries at a code', () => {
  it('are at most 150 in 15 minutes from one address', async () => {
    const { confirm } = setUp({ refusal: { status: 'expired' } });
    const statusOf = async (ip?: string) => (await confirm(token(), undefined, 'cena', ip)).status;

    const statuses = await acrossMinutes(150, statusOf);

    expect(statuses.every((status) => status === 400)).toBe(true);
    expect(await statusOf()).toBe(429);
    expect(await statusOf('2.2.2.2')).toBe(400);
  });
});

describe('a vote in an event that asks for the email', () => {
  it('is refused until the token has confirmed one', async () => {
    const { cast, mine, edit, participations } = setUp();
    const phone = token();

    const response = await cast(phone);

    expect([response.status, errorOf(response).code]).toEqual([403, 'EMAIL_NOT_CONFIRMED']);
    expect((await mine(phone)).status).toBe(403);
    expect((await edit(phone, evasVote)).status).toBe(403);
    expect(participations).toEqual([]);
  });

  it('is refused to a token that confirmed its email in another event', async () => {
    const { confirm, cast, participations } = setUp();
    const phone = token();
    await confirm(phone, undefined, 'viaje');

    expect(errorOf(await cast(phone)).code).toBe('EMAIL_NOT_CONFIRMED');
    expect(participations).toEqual([]);
  });

  it('is cast once for each email: another token of the same one is told it has voted', async () => {
    const { confirm, cast, participations } = setUp();
    const [phone, laptop] = [token(), token()];
    await confirm(phone);
    await confirm(laptop);
    await cast(phone);

    const response = await cast(laptop, { ...evasVote, name: 'Luis' });

    expect([response.status, errorOf(response).code]).toEqual([409, 'ALREADY_VOTED']);
    expect(participations.map(({ name }) => name)).toEqual(['Eva']);
  });

  it('is told it has voted when another token casts the vote of its email meanwhile', async () => {
    const dependencies = testDependencies({ publicEvents: { cena: found(cena()) } });
    const app = createApp({
      ...dependencies,
      participations: {
        transaction: (work) =>
          dependencies.participations.transaction((ballot) =>
            work({
              ...ballot,
              proof: () => Promise.resolve({ eventId: 'cena', emailFingerprint: 'eva' }),
              add: () => Promise.resolve(undefined),
            }),
          ),
      },
    });

    const response = await request(app)
      .post('/api/public/events/cena/participations')
      .set('X-Vote-Token', token())
      .send(evasVote);

    expect([response.status, errorOf(response).code]).toEqual([409, 'ALREADY_VOTED']);
  });

  it('gets the first answer when it is sent again with its token', async () => {
    const { confirm, cast, participations } = setUp();
    const phone = token();
    await confirm(phone);
    const first = await cast(phone);

    const again = await cast(phone);

    expect(first.body).not.toHaveProperty('repeated');
    expect(again.status).toBe(201);
    expect(again.body).toEqual({ ...(first.body as object), repeated: true });
    expect(participations).toHaveLength(1);
  });

  it('gets the first answer when the first send is stored just after it was looked for', async () => {
    const dependencies = testDependencies({ publicEvents: { cena: found(cena()) } });
    const stored: StoredParticipation = {
      id: 'the first',
      eventId: 'cena',
      vote: { name: 'Eva', votes: { [july6Id]: 'available', [july10Id]: 'preferred' } },
      byOrganizer: false,
    };
    let looks = 0;
    const app = createApp({
      ...dependencies,
      participations: {
        transaction: (work) =>
          dependencies.participations.transaction((ballot) =>
            work({
              ...ballot,
              proof: () => Promise.resolve({ eventId: 'cena', emailFingerprint: 'eva' }),
              participation: () => Promise.resolve((looks += 1) === 1 ? undefined : stored),
              participationOf: () => Promise.resolve(stored),
            }),
          ),
      },
    });

    const response = await request(app)
      .post('/api/public/events/cena/participations')
      .set('X-Vote-Token', token())
      .send(evasVote);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ participationId: 'the first', repeated: true });
  });

  it('needs a name', async () => {
    const { confirm, cast } = setUp();
    const phone = token();
    await confirm(phone);

    const response = await cast(phone, { votes: evasVote.votes });

    expect(errorOf(response).details).toEqual([{ code: 'NAME_TOO_SHORT' }]);
  });

  it('holds no vote for a token whose email has not voted', async () => {
    const { confirm, mine } = setUp();
    const phone = token();
    await confirm(phone);

    expect((await mine(phone)).status).toBe(403);
  });

  it('asks the other events for nothing more', async () => {
    const { cast, participations } = setUp();

    expect((await cast(token(), evasVote, 'nombres')).status).toBe(201);
    expect(participations[0]).not.toHaveProperty('emailFingerprint');
  });
});

describe('GET /api/public/events/:id/account-vote', () => {
  it('reads the vote the account signed in has, whichever device it was cast from', async () => {
    const { confirm, cast, accountVote } = setUp();
    const phone = token();
    await confirm(phone);
    await cast(phone);

    const response = await accountVote('eva');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ email: eva, vote: evasVote });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('says that it has none, and stores nothing', async () => {
    const { confirm, cast, accountVote, emailProofs, participations } = setUp();
    const phone = token();
    await confirm(phone);
    await cast(phone);
    const before = [emailProofs.length, participations.length];

    const response = await accountVote('luis');

    expect(response.body).toEqual({ email: 'luis@example.com', vote: null });
    expect([emailProofs.length, participations.length]).toEqual(before);
  });

  it('reads it once voting has closed', async () => {
    const { accountVote } = setUp({ events: { cena: found({ ...cena(), state: 'closed' }) } });

    expect((await accountVote('eva')).status).toBe(200);
  });

  it.each([
    ['nobody', undefined],
    ['a session that has ended', 'ended'],
  ])('refuses %s', async (_who, account) => {
    const { accountVote } = setUp();

    const response = await accountVote(account);

    expect(response.status).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHENTICATED');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('answers of an event that asks for no email as of none, and of a cancelled one its title', async () => {
    const { accountVote } = setUp({
      events: { nombres: found(cena('named')), viaje: { status: 'cancelled', title: 'Viaje' } },
    });

    for (const event of ['nombres', 'none']) {
      const response = await accountVote('eva', event);
      expect(response.status).toBe(404);
      expect(errorOf(response).code).toBe('NOT_FOUND');
    }
    const cancelled = await accountVote('eva', 'viaje');
    expect(cancelled.status).toBe(410);
    expect(errorOf(cancelled)).toMatchObject({ title: 'Viaje' });
  });
});
