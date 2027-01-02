import { randomUUID } from 'node:crypto';
import type { ManagedEvent } from '@qando/contracts/management';
import { closingInstant, type NewEvent } from '@qando/domain';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashCapabilityToken, newCapabilityToken } from '../../capability-token.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import {
  accounts,
  cancelledEvents,
  events,
  notifications,
  users,
  verifications,
} from '../../db/schema.js';
import {
  connectedApplicationRows,
  storeConnectedApplication,
} from '../../test/connected-application.js';
import {
  allowAtGoogle,
  startFakeGoogle,
  type FakeGoogle,
  type GooglePerson,
} from '../../test/fake-google.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import { signedInCookie } from '../../test/signed-in-cookie.js';
import {
  testDependencies,
  testFingerprintOf,
  testVoterTokens,
} from '../../test/test-dependencies.js';
import { waitingInTheDatabase } from '../../test/waiting-in-the-database.js';
import { createParticipations } from '../participations/participations-repository.js';
import { createNewEvents } from '../events/new-events-repository.js';
import { actingOrganizer } from '../management/managed-events.js';
import { createManagedEvents } from '../management/managed-events-repository.js';
import { createVoterLists } from '../voter-lists/voter-lists-repository.js';
import {
  createAuth,
  emailCodesOf,
  googleSignInOf,
  sessionsOf,
  type Auth,
  type AuthLogEntry,
} from './auth.js';

const origin = 'http://localhost:4200';

const before = 'ana.garcia@empresa.example';
const today = 'ana.lopez@empresa.example';

const ana: GooglePerson = {
  sub: '1001',
  email: before,
  email_verified: true,
  given_name: 'Ana',
  hd: 'empresa.example',
};
const renamed: GooglePerson = { ...ana, email: 'Ana.Lopez@empresa.example' };

describe('a Google account whose email has changed, against PostgreSQL and a server in Google’s place', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;
  let google: FakeGoogle;
  let auth: Auth;
  let app: ReturnType<typeof createApp>;
  let codes: ReturnType<typeof emailCodesOf>;
  const logged: AuthLogEntry[] = [];
  const log = (entry: AuthLogEntry) => logged.push(entry);

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await runMigrations(pool);
    db = createDatabase(pool);
    google = await startFakeGoogle();
    auth = createAuth({
      fingerprintOf: testFingerprintOf,
      db,
      secret: 'test-secret-for-the-integration-tests-only-0123456789',
      baseURL: origin,
      log,
      google: google.credentials,
    });
    codes = emailCodesOf(auth, {
      sendEmail: () => Promise.reject(new Error('No email is sent in this test')),
      log,
    });
  });

  let earlier: string;

  beforeEach(async () => {
    // One for each test: it counts the sign-ins an address starts in an hour.
    app = createApp({
      ...testDependencies(),
      sessions: sessionsOf(auth),
      googleSignIn: googleSignInOf(auth, { log }),
      signInCodes: codes.signInCodes,
      accountDeletion: codes.accountDeletion,
      managedEvents: createManagedEvents(db, testFingerprintOf, testVoterTokens),
      now: () => new Date(),
    });
    earlier = cookiesOf(await signIn(ana));
  });

  afterEach(async () => {
    await db.delete(events);
    await db.delete(cancelledEvents);
    await db.delete(users);
    await db.delete(verifications);
    logged.length = 0;
  });

  afterAll(async () => {
    await google.close();
    await pool.end();
    await database.drop();
  });

  const signIn = async (person: GooglePerson) => {
    const started = await request(app)
      .post('/api/auth/google')
      .set('Origin', origin)
      .send({ from: '/sign-in', returnTo: '/my-events' });
    const { continueTo } = started.body as { continueTo: string };
    return request(app)
      .get(`/api/auth/callback/google?${allowAtGoogle(continueTo, person)}`)
      .set('Cookie', cookiesOf(started));
  };

  const accountIn = async (cookie: string) =>
    (await request(app).get('/api/auth/session').set('Cookie', cookie)).body as unknown;

  const titlesIn = async (cookie: string) =>
    ((await request(app).get('/api/me/events').set('Cookie', cookie)).body as { title: string }[])
      .map(({ title }) => title)
      .toSorted();

  const idOf = async (email: string) => {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (!user) throw new Error(`No account has ${email}`);
    return user.id;
  };

  const organize = async (
    email: string,
    title: string,
    voterIdentity: NewEvent['voterIdentity'] = 'named',
  ) => {
    const managementToken = newCapabilityToken();
    const created = await createNewEvents(db, () => new Date()).create(
      await idOf(email),
      { managementToken },
      { ...event(title), voterIdentity },
      'Ana',
    );
    if (created === 'taken') throw new Error('The event of the test was not created');
    return { publicId: created.participationId, managementToken };
  };

  const recipients = async (title: string) =>
    (
      await db
        .select({ type: notifications.type, to: notifications.recipient })
        .from(notifications)
        .innerJoin(events, eq(events.id, notifications.eventId))
        .where(eq(events.title, title))
        .orderBy(notifications.type)
    ).map(({ type, to }) => `${type}: ${to}`);

  describe('in an event that asks its voters for the email', () => {
    const votes = (publicId: string, tokens: Record<string, string>) =>
      createParticipations(db, testFingerprintOf, testVoterTokens).transaction(async (ballot) => {
        const lookup = await ballot.event(publicId);
        if (lookup.status !== 'found') throw new Error('No such event');
        const { id, optionIds } = lookup.event;
        const states = Object.fromEntries(
          optionIds.map((option) => [option, 'available' as const]),
        );
        for (const [email, token] of Object.entries(tokens)) {
          const tokenHash = hashCapabilityToken(token);
          const emailFingerprint = testFingerprintOf(id, email);
          await ballot.confirmEmail(id, tokenHash, emailFingerprint);
          await ballot.add(id, { tokenHash, emailFingerprint }, { name: email, votes: states });
        }
      });

    const organizersVote = async ({
      publicId,
      managementToken,
    }: {
      publicId: string;
      managementToken: string;
    }) =>
      (await request(app).get(`/api/events/${publicId}`).set('X-Management-Token', managementToken))
        .body as ManagedEvent;

    const voteOf = (publicId: string, email: string) =>
      createParticipations(db, testFingerprintOf, testVoterTokens).transaction(async (ballot) => {
        const lookup = await ballot.event(publicId);
        if (lookup.status !== 'found') throw new Error('No such event');
        return ballot.participationOf(lookup.event.id, testFingerprintOf(lookup.event.id, email));
      });

    const readWith = (publicId: string, token: string) =>
      request(
        createApp({
          ...testDependencies(),
          participations: createParticipations(db, testFingerprintOf, testVoterTokens),
        }),
      )
        .get(`/api/public/events/${publicId}/participations/mine`)
        .set('X-Vote-Token', token);

    it('the vote the organizer cast with the old email stays theirs, and is of the new one', async () => {
      const cena = await organize(before, 'Cena', 'verified');
      const token = newCapabilityToken();
      await votes(cena.publicId, { [before]: token });

      await signIn(renamed);

      expect(await organizersVote(cena)).toMatchObject({ voters: 1 });
      expect((await organizersVote(cena)).organizerVote).not.toBeNull();
      expect((await voteOf(cena.publicId, today))?.vote.name).toBe(before);
    });

    it('whoever has the old email now finds no vote, nor does a browser that had confirmed it', async () => {
      const cena = await organize(before, 'Cena', 'verified');
      const token = newCapabilityToken();
      await votes(cena.publicId, { [before]: token });
      expect((await readWith(cena.publicId, token)).status).toBe(200);

      await signIn(renamed);

      expect(await voteOf(cena.publicId, before)).toBeUndefined();
      expect((await readWith(cena.publicId, token)).status).toBe(403);
    });

    it.each([
      ['the new email', [before, today] as const],
      ['the old email', [today, before] as const],
    ])('of a vote of each email, the last one sent stays: %s', async (_case, inOrder) => {
      const cena = await organize(before, 'Cena', 'verified');
      const tokens = { [before]: newCapabilityToken(), [today]: newCapabilityToken() };
      for (const email of inOrder) await votes(cena.publicId, { [email]: tokens[email] });

      await signIn(renamed);

      expect(await organizersVote(cena)).toMatchObject({ voters: 1 });
      expect((await organizersVote(cena)).organizerVote).not.toBeNull();
      expect((await readWith(cena.publicId, tokens[today])).body).toMatchObject({
        name: inOrder[1],
      });
      expect((await readWith(cena.publicId, tokens[before])).status).toBe(403);
    });

    it('in an event of the account that had the new one, the old email’s vote may be of whoever has it now, and stays theirs', async () => {
      await signedInCookie(auth, today);
      const cena = await organize(today, 'Cena', 'verified');
      const tokens = { [today]: newCapabilityToken(), [before]: newCapabilityToken() };
      await votes(cena.publicId, tokens);

      await signIn(renamed);

      expect(await organizersVote(cena)).toMatchObject({ voters: 2 });
      for (const email of [today, before] as const) {
        expect((await readWith(cena.publicId, tokens[email])).body).toMatchObject({ name: email });
      }
    });

    it('another way of writing the same mailbox takes the vote from no browser that had confirmed it', async () => {
      const [old, current] = ['ana@googlemail.com', 'ana@gmail.com'];
      const person: GooglePerson = { sub: '1002', email: old, email_verified: true };
      await signIn(person);
      const cena = await organize(old, 'Cena', 'verified');
      const token = newCapabilityToken();
      await votes(cena.publicId, { [old]: token });

      const back = await signIn({ ...person, email: current });

      expect(await accountIn(cookiesOf(back))).toMatchObject({ email: current });
      expect(await organizersVote(cena)).toMatchObject({ voters: 1 });
      expect((await readWith(cena.publicId, token)).status).toBe(200);
    });

    it('the votes of others are left as they were', async () => {
      const cena = await organize(before, 'Cena', 'verified');
      const token = newCapabilityToken();
      await votes(cena.publicId, { 'luis@example.com': token });

      await signIn(renamed);

      expect((await organizersVote(cena)).organizerVote).toBeNull();
      expect((await readWith(cena.publicId, token)).body).toMatchObject({
        name: 'luis@example.com',
      });
    });
  });

  it('takes the new email, and the emails of its events go to it', async () => {
    await organize(before, 'Cine');

    const back = await signIn(renamed);

    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: today });
    expect(await db.$count(users)).toBe(1);
    expect(await recipients('Cine')).toEqual([`summary: ${today}`, `voting_closed: ${today}`]);
    const [kept] = await db.select({ email: events.organizerEmail }).from(events);
    expect(kept?.email).toBe(today);
  });

  it('keeps the name its person gave it, and Google signs in to it once a code of the new email has', async () => {
    await db.update(users).set({ name: 'Anita' });

    const back = cookiesOf(await signIn(renamed));
    const withCode = await signedInCookie(auth, today);

    for (const cookie of [back, withCode, cookiesOf(await signIn(renamed))]) {
      expect(await accountIn(cookie)).toEqual({ name: 'Anita', email: today });
    }
    expect(await db.$count(accounts)).toBe(1);
  });

  it('sends to the new email what is tried again, and leaves what was sent as it was', async () => {
    await organize(before, 'Cine');
    await db
      .update(notifications)
      .set({ status: 'sent', sentAt: new Date() })
      .where(eq(notifications.type, 'summary'));
    await db
      .update(notifications)
      .set({ status: 'failed' })
      .where(eq(notifications.type, 'voting_closed'));

    await signIn(renamed);

    expect(await recipients('Cine')).toEqual([`summary: ${before}`, `voting_closed: ${today}`]);
  });

  it('ends what the account was open in, which may be of whoever has the old email now', async () => {
    const byOldEmail = await signedInCookie(auth, before);
    await storeConnectedApplication(db, await idOf(before));

    const back = await signIn(renamed);

    expect(await accountIn(earlier)).toBeNull();
    expect(await accountIn(byOldEmail)).toBeNull();
    expect(await connectedApplicationRows(db, await idOf(today))).toEqual({
      consents: 0,
      refreshTokens: 0,
    });
    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: today });
  });

  it('ends nothing when the email has not changed', async () => {
    await signIn(ana);

    expect(await accountIn(earlier)).toEqual({ name: 'Ana', email: before });
  });

  it('leaves the events of others as they were', async () => {
    await signedInCookie(auth, 'luis@example.com');
    await organize('luis@example.com', 'Ruta');

    await signIn(renamed);

    expect(await recipients('Ruta')).toEqual([
      'summary: luis@example.com',
      'voting_closed: luis@example.com',
    ]);
    expect(await titlesIn(await signedInCookie(auth, 'luis@example.com'))).toEqual(['Ruta']);
  });

  it('keeps its email while Google does not answer for the new one', async () => {
    const back = await signIn({ ...renamed, hd: undefined });

    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: before });
  });

  it('joins the account the new email had, with all it organized, and ends its sessions and connections', async () => {
    await organize(before, 'Cine');
    const other = await signedInCookie(auth, today);
    await organize(today, 'Cena');
    await cancel(await organize(today, 'Ruta'));
    await storeConnectedApplication(db, await idOf(today));

    const back = await signIn(renamed);

    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: today });
    expect(await titlesIn(cookiesOf(back))).toEqual(['Cena', 'Cine']);
    expect(await recipients('Cena')).toEqual([`summary: ${today}`, `voting_closed: ${today}`]);
    const [cancelled] = await db.select({ ownerId: cancelledEvents.ownerId }).from(cancelledEvents);
    expect(cancelled?.ownerId).toBe(await idOf(today));
    expect(await accountIn(other)).toBeNull();
    expect(await connectedApplicationRows(db, await idOf(today))).toEqual({
      consents: 0,
      refreshTokens: 0,
    });
    expect(await db.$count(users)).toBe(1);
  });

  it('keeps its lists of who votes, and those of the account it joins', async () => {
    await signedInCookie(auth, today);
    const voterLists = createVoterLists(db);
    const familia = { id: randomUUID(), name: 'Familia', people: [{ name: 'Hugo' }] };
    const padel = { id: randomUUID(), name: 'Pádel', people: [{ name: 'Marta' }] };
    const saved = [
      await voterLists.save(await idOf(before), familia),
      await voterLists.save(await idOf(today), padel),
    ];

    await signIn(renamed);

    const kept = await voterLists.of(await idOf(today));
    expect(kept).toHaveLength(2);
    expect(kept.map((list) => ({ status: 'saved', list }))).toEqual(expect.arrayContaining(saved));
  });

  it('keeps the name of the account it joins when it has none', async () => {
    await db.update(users).set({ name: '' });
    await signedInCookie(auth, today);
    await db.update(users).set({ name: 'Anita' }).where(eq(users.email, today));

    const back = await signIn(renamed);

    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Anita', email: today });
  });

  it('leaves both accounts as they were when the other one has a Google account of its own', async () => {
    await signIn({ ...renamed, sub: '2002', given_name: 'Luis' });
    await organize(before, 'Cine');
    await organize(today, 'Cena');

    const back = await signIn(renamed);

    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: before });
    expect(await titlesIn(cookiesOf(back))).toEqual(['Cine']);
    expect(await recipients('Cine')).toEqual([`summary: ${before}`, `voting_closed: ${before}`]);
    expect(await db.$count(accounts)).toBe(2);
  });

  it('leaves its email as it was once another Google account signs in to it too', async () => {
    const luis = { ...ana, sub: '2002', given_name: 'Luis' };
    await signIn(luis);
    await organize(before, 'Cine');
    await signedInCookie(auth, today);
    await organize(today, 'Cena');

    const back = await signIn(renamed);

    expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: before });
    expect(await titlesIn(cookiesOf(back))).toEqual(['Cine']);
    expect(await recipients('Cine')).toEqual([`summary: ${before}`, `voting_closed: ${before}`]);
  });

  it('joins them once when several sign-ins come at once', async () => {
    await signedInCookie(auth, today);
    await organize(today, 'Cena');

    const backs = await Promise.all([signIn(renamed), signIn(renamed), signIn(renamed)]);

    for (const back of backs) {
      expect(await accountIn(cookiesOf(back))).toEqual({ name: 'Ana', email: today });
      expect(await titlesIn(cookiesOf(back))).toEqual(['Cena']);
    }
    expect(await db.$count(users)).toBe(1);
    expect(logged).toEqual([]);
  });

  it('joins the account a code is making for the new email meanwhile', async () => {
    const code = await auth.api.createVerificationOTP({ body: { email: today, type: 'sign-in' } });
    const holder = await pool.connect();
    try {
      // The code's sign-in has made the account, and waits to open its session.
      await holder.query('BEGIN; LOCK TABLE sessions IN SHARE MODE');
      const byCode = request(app)
        .post('/api/auth/sign-in')
        .set('Origin', origin)
        .send({ email: today, code })
        .then((response) => response);
      await waitingInTheDatabase(pool, 1);
      const byGoogle = signIn(renamed);
      await waitingInTheDatabase(pool, 2);
      await holder.query('COMMIT');

      expect((await byCode).status).toBe(200);
      expect(await accountIn(cookiesOf(await byGoogle))).toEqual({ name: 'Ana', email: today });
      expect(await db.$count(users)).toBe(1);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('leaves the email it had to whoever signs in with it meanwhile, with an account of their own', async () => {
    await organize(before, 'Cine');
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN; SELECT id FROM notifications FOR UPDATE');
      const moving = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      const taking = signIn({ ...ana, sub: '2002', given_name: 'Luis' });
      await waitingInTheDatabase(pool, 2);
      await holder.query('COMMIT');

      expect(await accountIn(cookiesOf(await moving))).toEqual({ name: 'Ana', email: today });
      expect(await accountIn(cookiesOf(await taking))).toEqual({ name: 'Luis', email: before });
      expect(await titlesIn(cookiesOf(await taking))).toEqual([]);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('leaves the email it had to whoever enters with its code meanwhile, with an account of their own', async () => {
    await organize(before, 'Cine');
    const code = await auth.api.createVerificationOTP({ body: { email: before, type: 'sign-in' } });
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN; SELECT id FROM notifications FOR UPDATE');
      const moving = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      const entering = request(app)
        .post('/api/auth/sign-in')
        .set('Origin', origin)
        .send({ email: before, code })
        .then((response) => response);
      await waitingInTheDatabase(pool, 2);
      await holder.query('COMMIT');

      const entered = await entering;
      expect(entered.status).toBe(200);
      expect(await accountIn(cookiesOf(entered))).toEqual({ name: '', email: before });
      expect(await titlesIn(cookiesOf(entered))).toEqual([]);
      expect(await titlesIn(cookiesOf(await moving))).toEqual(['Cine']);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('takes no connection an earlier session of the account is making meanwhile', async () => {
    await organize(before, 'Cine');
    const id = await idOf(before);
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN; SELECT id FROM notifications FOR UPDATE');
      const moving = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      const connecting = storeConnectedApplication(db, id).then(
        () => 'connected',
        () => 'refused',
      );
      await waitingInTheDatabase(pool, 2);
      await holder.query('COMMIT');
      await moving;

      expect(await connecting).toBe('refused');
      expect(await connectedApplicationRows(db, await idOf(today))).toEqual({
        consents: 0,
        refreshTokens: 0,
      });
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('joins what is left of an event the other account is cancelling meanwhile', async () => {
    await signedInCookie(auth, today);
    await organize(today, 'Ruta');
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(
        `WITH gone AS (DELETE FROM events RETURNING public_id, results_id, title, owner_id)
         INSERT INTO cancelled_events (public_id, results_id, title, owner_id) SELECT * FROM gone`,
      );
      const joining = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      await holder.query('COMMIT');
      await joining;

      const [left] = await db.select({ ownerId: cancelledEvents.ownerId }).from(cancelledEvents);
      expect(left?.ownerId).toBe(await idOf(today));
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('joins an event the other account is creating meanwhile', async () => {
    await signedInCookie(auth, today);
    const id = await idOf(today);
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [id]);
      const joining = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      await holder.query(
        `INSERT INTO events (owner_id, public_id, results_id, management_token_hash,
           organizer_email, title, time_zone, deadline, closes_at, voter_identity)
         VALUES ($1, 'p', 'r', 'h', $2, 'Cena', 'Europe/Madrid', '2027-01-10', now(), 'named')`,
        [id, today],
      );
      await holder.query('COMMIT');

      expect(await titlesIn(cookiesOf(await joining))).toEqual(['Cena']);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it.each([
    ['the account it joins', today],
    ['the account itself', before],
  ])('deletes nothing when the deletion of %s was asked for meanwhile', async (_, email) => {
    const cookie = await signedInCookie(auth, email);
    if (email !== today) await signedInCookie(auth, today);
    await organize(before, 'Cine');
    await organize(today, 'Cena');
    const code = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } });
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN; SELECT id FROM notifications FOR UPDATE');
      const joining = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      const deleting = request(app)
        .post('/api/me/deletion')
        .set('Origin', origin)
        .set('Cookie', cookie)
        .send({ code })
        .then((response) => response);
      await waitingInTheDatabase(pool, 2);
      await holder.query('COMMIT');

      const deleted = await deleting;
      expect(deleted.status).toBe(400);
      expect(deleted.body).toMatchObject({ error: { code: 'CODE_EXPIRED' } });
      expect(await titlesIn(cookiesOf(await joining))).toEqual(['Cena', 'Cine']);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  it('leaves the other account as it was when its own is deleted meanwhile', async () => {
    const other = await signedInCookie(auth, today);
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('DELETE FROM users WHERE email = $1', [before]);
      const signingIn = signIn(renamed);
      await waitingInTheDatabase(pool, 1);
      await holder.query('COMMIT');

      expect((await signingIn).headers.location).toBe('/sign-in#google-sign-in-failed');
      expect(await accountIn(other)).toEqual({ name: '', email: today });
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });

  const cancel = async (links: { publicId: string; managementToken: string }) => {
    const managedEvents = createManagedEvents(db, testFingerprintOf, testVoterTokens);
    const access = await actingOrganizer(managedEvents, links.publicId, links);
    if (access.status !== 'granted') throw new Error('The management link should manage it');
    await managedEvents.cancel(access.organizer);
  };
});

function event(title: string): NewEvent {
  return {
    title,
    note: null,
    timeZone: 'Europe/Madrid',
    deadline: '2027-01-10',
    closesAt: closingInstant('2027-01-10', 'Europe/Madrid'),
    voterIdentity: 'named',
    options: [{ dates: { kind: 'single', date: '2027-01-20' }, time: null }],
  };
}

function cookiesOf(response: request.Response): string {
  return (response.get('Set-Cookie') ?? []).map((cookie) => cookie.split(';')[0]).join('; ');
}
