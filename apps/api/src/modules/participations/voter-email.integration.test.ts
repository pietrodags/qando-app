import { randomBytes } from 'node:crypto';
import type { VoterIdentity } from '@qando/contracts/public-events';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken } from '../../capability-token.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { emailProofs, events, participations, users, verifications } from '../../db/schema.js';
import type { EmailContent } from '../../email/email.js';
import { seedEvent } from '../../seed/seed-event.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import {
  testDependencies,
  testFingerprintOf,
  testVoterTokens,
} from '../../test/test-dependencies.js';
import { waitingInTheDatabase } from '../../test/waiting-in-the-database.js';
import { createAuth, emailCodesOf, sessionsOf, type AuthLogEntry } from '../auth/auth.js';
import { createParticipations } from './participations-repository.js';

const origin = 'http://localhost:4200';
const secret = 'test-secret-for-the-integration-tests-only-0123456789';
const errorOf = (response: request.Response) =>
  (response.body as { error: { code: string; attemptsLeft?: number } }).error;

describe('the voter’s email against PostgreSQL', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let refusing = false;
  let failureExpected = false;
  let inbox: ({ readonly to: string } & EmailContent)[] = [];
  let logged: AuthLogEntry[] = [];

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await runMigrations(pool);
    db = createDatabase(pool);
  });

  // A new app for each test: its send limits start empty.
  beforeEach(() => {
    const log = (entry: AuthLogEntry) => logged.push(entry);
    const auth = createAuth({ fingerprintOf: testFingerprintOf, db, secret, baseURL: origin, log });
    const codes = emailCodesOf(auth, {
      sendEmail: (email) => {
        if (refusing) return Promise.reject(new Error('Mailbox unavailable'));
        inbox.push(email);
        return Promise.resolve();
      },
      log,
    });
    app = createApp({
      ...testDependencies(),
      sessions: sessionsOf(auth),
      signInCodes: codes.signInCodes,
      voterCodes: codes.voterCodes,
      participations: createParticipations(db, testFingerprintOf, testVoterTokens),
      now: () => new Date(),
      logError: (entry) => {
        if (!failureExpected) throw new Error(`Unexpected failure: ${JSON.stringify(entry)}`);
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    refusing = false;
    failureExpected = false;
    inbox = [];
    logged = [];
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const token = () => randomBytes(16).toString('base64url');
  const newEmail = () => `eva-${randomBytes(4).toString('hex')}@example.com`;

  async function storeEvent(voterIdentity: VoterIdentity = 'verified') {
    const seeded = await seedEvent(db, {
      title: 'Cena de verano',
      organizer: { name: 'Marta', email: 'marta@example.com' },
      options: ['2099-07-06', '2099-07-10'],
      deadline: '2099-07-01',
      voterIdentity,
    });
    const [july6, july10] = seeded.optionIds as [string, string];
    return {
      id: seeded.eventId!,
      publicId: seeded.publicId,
      vote: { name: 'Eva', votes: { [july6]: 'available', [july10]: 'preferred' } },
    };
  }

  const post = (path: string, body: object) =>
    request(app).post(path).set('Origin', origin).send(body);
  const sendCode = (publicId: string, email: string) =>
    post(`/api/public/events/${publicId}/voter-code`, { email });
  const confirm = (publicId: string, voteToken: string, email: string, code?: string) =>
    post(`/api/public/events/${publicId}/voter-email`, { email, code }).set(
      'X-Vote-Token',
      voteToken,
    );
  const cast = (publicId: string, voteToken: string, vote: object) =>
    post(`/api/public/events/${publicId}/participations`, vote).set('X-Vote-Token', voteToken);
  const mine = (publicId: string, voteToken: string) =>
    request(app)
      .get(`/api/public/events/${publicId}/participations/mine`)
      .set('X-Vote-Token', voteToken);

  const lastCode = () => /^(\d{6}) /.exec(inbox.at(-1)?.subject ?? '')?.[1] ?? '';
  const otherThan = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

  async function codeFor(publicId: string, email: string): Promise<string> {
    expect((await sendCode(publicId, email)).status).toBe(200);
    return lastCode();
  }

  async function confirmedToken(publicId: string, email: string): Promise<string> {
    const voteToken = token();
    const code = await codeFor(publicId, email);
    expect((await confirm(publicId, voteToken, email, code)).status).toBe(200);
    return voteToken;
  }

  it('sends the code in an email that names neither the event nor its organizer', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();

    const code = await codeFor(publicId, email);

    expect(code).toMatch(/^\d{6}$/);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ to: email, subject: `${code} es tu código de qando` });
    expect(inbox[0]?.text).toContain('Tu código para votar en qando es:');
    expect(JSON.stringify(inbox[0])).not.toMatch(/Cena|Marta/);
  });

  it('stores one vote for the email, found and edited from another device', async () => {
    const { id, publicId, vote } = await storeEvent();
    const email = newEmail();
    const phone = await confirmedToken(publicId, email);
    expect((await cast(publicId, phone, vote)).status).toBe(201);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });

    const laptop = token();
    const code = await codeFor(publicId, email);
    const response = await confirm(publicId, laptop, email, code);

    expect([response.status, response.body]).toEqual([200, { vote }]);
    expect(errorOf(await cast(publicId, laptop, vote)).code).toBe('ALREADY_VOTED');
    expect((await mine(publicId, laptop)).body).toEqual(vote);
    expect(await db.$count(participations, eq(participations.eventId, id))).toBe(1);
  });

  it('keeps the email nowhere: neither with the code, nor the proof, nor the vote', async () => {
    const { id, publicId, vote } = await storeEvent();
    const email = newEmail();
    await codeFor(publicId, email);
    const stored = async () =>
      JSON.stringify([
        await db.select().from(verifications),
        await db.select().from(emailProofs).where(eq(emailProofs.eventId, id)),
        await db.select().from(participations).where(eq(participations.eventId, id)),
        await db.select().from(users).where(eq(users.email, email)),
      ]);
    const name = email.split('@')[0]!;
    expect(await stored()).not.toContain(name);

    const phone = token();
    await confirm(publicId, phone, email, lastCode());
    await cast(publicId, phone, vote);

    expect(await db.$count(emailProofs, eq(emailProofs.eventId, id))).toBe(1);
    expect(await stored()).not.toContain(name);
  });

  it('takes a code once', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    await confirm(publicId, token(), email, code);

    expect(errorOf(await confirm(publicId, token(), email, code)).code).toBe('CODE_EXPIRED');
  });

  it('counts the wrong tries down, and voids the code at the fifth, even for the right one', async () => {
    const { id, publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);

    const errors = [];
    for (let tried = 0; tried < 5; tried += 1) {
      errors.push(errorOf(await confirm(publicId, token(), email, otherThan(code))));
    }

    expect(errors.map(({ code: reason, attemptsLeft }) => attemptsLeft ?? reason)).toEqual([
      4,
      3,
      2,
      1,
      'TOO_MANY_ATTEMPTS',
    ]);
    expect(errorOf(await confirm(publicId, token(), email, code)).code).toBe('TOO_MANY_ATTEMPTS');
    expect(await db.$count(emailProofs, eq(emailProofs.eventId, id))).toBe(0);
  });

  it('takes the right code after 4 wrong tries', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    for (let tried = 0; tried < 4; tried += 1) {
      await confirm(publicId, token(), email, otherThan(code));
    }

    expect((await confirm(publicId, token(), email, code)).status).toBe(200);
  });

  it('refuses a code after its 10 minutes, and one never sent, as expired', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    expect(errorOf(await confirm(publicId, token(), email, '482915')).code).toBe('CODE_EXPIRED');
    const code = await codeFor(publicId, email);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 + 1000 });

    expect(errorOf(await confirm(publicId, token(), email, code)).code).toBe('CODE_EXPIRED');
  });

  it('holds for its event alone, and opens no session', async () => {
    const [cena, viaje] = [await storeEvent(), await storeEvent()];
    const email = newEmail();
    const code = await codeFor(cena.publicId, email);

    expect(errorOf(await confirm(viaje.publicId, token(), email, code)).code).toBe('CODE_EXPIRED');
    expect(errorOf(await post('/api/auth/sign-in', { email, code })).code).toBe('CODE_EXPIRED');
    const confirmed = await confirm(cena.publicId, token(), email, code);
    expect(confirmed.status).toBe(200);
    expect(confirmed.headers['set-cookie']).toBeUndefined();
  });

  it('is not the code that signs in, which confirms no vote', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    await post('/api/auth/sign-in-code', { email });

    expect(errorOf(await confirm(publicId, token(), email, lastCode())).code).toBe('CODE_EXPIRED');
  });

  it('keeps the last code when a new one is not delivered, and logs it without the address', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
    refusing = true;

    expect((await sendCode(publicId, email)).status).toBe(502);

    expect(logged).toMatchObject([{ level: 'error', message: 'Voter’s code not delivered' }]);
    expect(JSON.stringify(logged)).not.toContain(email);
    expect((await confirm(publicId, token(), email, code)).status).toBe(200);
  });

  it('leaves the code good when what it confirms cannot be stored', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    failureExpected = true;
    await pool.query('ALTER TABLE email_proofs ADD CONSTRAINT refused CHECK (false) NOT VALID');
    const failed = await confirm(publicId, token(), email, code);
    await pool.query('ALTER TABLE email_proofs DROP CONSTRAINT refused');

    expect(failed.status).toBe(500);
    expect((await confirm(publicId, token(), email, code)).status).toBe(200);
  });

  it('stores one vote when two devices of one email vote at once', async () => {
    const { id, publicId, vote } = await storeEvent();
    const email = newEmail();
    const phone = await confirmedToken(publicId, email);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
    const laptop = await confirmedToken(publicId, email);

    const answers = await Promise.all([
      cast(publicId, phone, vote),
      cast(publicId, laptop, vote),
      cast(publicId, phone, vote),
    ]);

    expect(await db.$count(participations, eq(participations.eventId, id))).toBe(1);
    const [first, other, again] = answers.map(({ status }) => status);
    expect(again).toBe(first);
    expect([first, other].sort()).toEqual([201, 409]);
  });

  async function signIn(email: string): Promise<string> {
    await post('/api/auth/sign-in-code', { email });
    const signedIn = await post('/api/auth/sign-in', { email, code: lastCode() });
    const cookie = signedIn
      .get('Set-Cookie')
      ?.map((set) => set.split(';')[0])
      .join('; ');
    if (cookie === undefined) throw new Error('Nobody is signed in');
    return cookie;
  }

  it('confirms with the session of the email, and with no other', async () => {
    const { publicId, vote } = await storeEvent();
    const email = newEmail();
    const cookie = await signIn(email);
    const phone = token();

    const other = await confirm(publicId, token(), newEmail()).set('Cookie', cookie);
    const own = await confirm(publicId, phone, email).set('Cookie', cookie);

    expect(other.status).toBe(401);
    expect([own.status, own.body]).toEqual([200, { vote: null }]);
    expect((await cast(publicId, phone, vote)).status).toBe(201);
  });

  it('tells the account signed in of the vote it cast with a code, storing no proof', async () => {
    const { id, publicId, vote } = await storeEvent();
    const email = newEmail();
    await cast(publicId, await confirmedToken(publicId, email), vote);
    const accountVote = (cookie: string) =>
      request(app).get(`/api/public/events/${publicId}/account-vote`).set('Cookie', cookie);

    const own = await accountVote(await signIn(email));
    const another = newEmail();
    const other = await accountVote(await signIn(another));

    expect(own.body).toEqual({ email, vote });
    expect(other.body).toEqual({ email: another, vote: null });
    expect(await db.$count(emailProofs, eq(emailProofs.eventId, id))).toBe(1);
  });

  it('answers the same to one confirmation sent twice at once', async () => {
    const { id, publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    const phone = token();

    const answers = await Promise.all([1, 2, 3].map(() => confirm(publicId, phone, email, code)));

    expect(answers.map(({ status, body }) => [status, body as unknown])).toEqual(
      [1, 2, 3].map(() => [200, { vote: null }]),
    );
    expect(await db.$count(emailProofs, eq(emailProofs.eventId, id))).toBe(1);
  });

  it('counts every wrong try of several sent at once', async () => {
    const { publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);

    const answers = await Promise.all(
      Array.from({ length: 8 }, () => confirm(publicId, token(), email, otherThan(code))),
    );

    const told = answers
      .map(errorOf)
      .map(({ code: reason, attemptsLeft }) => attemptsLeft ?? reason);
    expect(told.filter((left) => typeof left === 'number').sort()).toEqual([1, 2, 3, 4]);
    expect(told.filter((left) => left === 'TOO_MANY_ATTEMPTS')).toHaveLength(4);
  });

  it('leaves the code good for a new token when the one sent is of another event', async () => {
    const [cena, viaje] = [await storeEvent(), await storeEvent()];
    const email = newEmail();
    const phone = await confirmedToken(viaje.publicId, email);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 });
    const code = await codeFor(cena.publicId, email);

    expect((await confirm(cena.publicId, phone, email, code)).status).toBe(400);
    expect((await confirm(cena.publicId, token(), email, code)).status).toBe(200);
  });

  it('leaves the code good when its token confirms another email at the same moment', async () => {
    const { id, publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    const phone = token();

    const answer = await db.transaction(async (tx) => {
      await tx.insert(emailProofs).values({
        eventId: id,
        tokenHash: hashCapabilityToken(phone),
        emailFingerprint: 'another email',
      });
      const sent = confirm(publicId, phone, email, code).then((response) => response);
      await waitingInTheDatabase(pool, 1);
      return { sent };
    });

    expect((await answer.sent).status).toBe(400);
    expect((await confirm(publicId, token(), email, code)).status).toBe(200);
  });

  it('refuses a token that confirmed the email and then voted in another event', async () => {
    const [cena, viaje] = [await storeEvent(), await storeEvent('named')];
    const email = newEmail();
    const phone = await confirmedToken(cena.publicId, email);
    expect((await cast(viaje.publicId, phone, viaje.vote)).status).toBe(201);

    const response = await confirm(cena.publicId, phone, email, '000000');

    expect(response.status).toBe(400);
    expect(errorOf(response)).toMatchObject({ details: [{ code: 'VOTE_TOKEN_TAKEN' }] });
  });

  it('confirms nothing in an event deleted since the code was sent', async () => {
    const { id, publicId } = await storeEvent();
    const email = newEmail();
    const code = await codeFor(publicId, email);
    await db.delete(events).where(eq(events.id, id));

    expect((await confirm(publicId, token(), email, code)).status).toBe(404);
  });
});
