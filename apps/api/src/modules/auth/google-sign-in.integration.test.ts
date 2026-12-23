import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { accounts, sessions, users, verifications } from '../../db/schema.js';
import { startFakeGoogle, type FakeGoogle, type GooglePerson } from '../../test/fake-google.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import { signedInCookie } from '../../test/signed-in-cookie.js';
import { markSet } from '../../test/signed-in-mark.js';
import { testDependencies } from '../../test/test-dependencies.js';
import { createNewEvents } from '../events/new-events-repository.js';
import { createAuth, googleSignInOf, sessionsOf, type Auth, type AuthLogEntry } from './auth.js';

const origin = 'http://localhost:4200';
const secret = 'test-secret-for-the-integration-tests-only-0123456789';

const ana: GooglePerson = {
  sub: '1001',
  email: 'Ana@Example.com',
  email_verified: true,
  given_name: 'Ana',
  name: 'Ana García López',
  picture: 'https://google.example/ana.jpg',
};

const fromWizard = { from: '/new', returnTo: '/new' };

describe('sign-in with Google against PostgreSQL and a server in Google’s place', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;
  let google: FakeGoogle;
  let auth: Auth;
  let app: ReturnType<typeof createApp>;
  const logged: AuthLogEntry[] = [];

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await runMigrations(pool);
    db = createDatabase(pool);
    google = await startFakeGoogle();
    auth = createAuth({
      db,
      secret,
      baseURL: origin,
      log: (entry) => logged.push(entry),
      google: google.credentials,
    });
    app = createApp({
      ...testDependencies(),
      sessions: sessionsOf(auth),
      googleSignIn: googleSignInOf(auth, { log: (entry) => logged.push(entry) }),
      newEvents: createNewEvents(db, () => new Date()),
    });
  });

  afterEach(async () => {
    await db.delete(users);
    await db.delete(verifications);
    logged.length = 0;
  });

  afterAll(async () => {
    await google.close();
    await pool.end();
    await database.drop();
  });

  const start = async (body: object = fromWizard) => {
    const started = await request(app).post('/api/auth/google').set('Origin', origin).send(body);
    expect(started.status).toBe(200);
    return {
      address: (started.body as { continueTo: string }).continueTo,
      cookie: cookiesOf(started),
    };
  };

  const comeBack = (query: string, cookie: string) =>
    request(app).get(`/api/auth/callback/google?${query}`).set('Cookie', cookie);

  const signIn = async (person: GooglePerson, body: object = fromWizard) => {
    const { address, cookie } = await start(body);
    return comeBack(google.allow(address, person), cookie);
  };

  const accountOf = async (response: request.Response) =>
    (await request(app).get('/api/auth/session').set('Cookie', cookiesOf(response)))
      .body as unknown;

  it('sends the browser to Google asking who the person is, and nothing else', async () => {
    const { address } = await start();

    const { origin: at, pathname, searchParams } = new URL(address);
    expect(`${at}${pathname}`).toBe('https://google.example/authorize');
    expect(Object.fromEntries(searchParams)).toEqual({
      response_type: 'code',
      client_id: google.credentials.clientId,
      redirect_uri: `${origin}/api/auth/callback/google`,
      scope: 'openid email profile',
      prompt: 'select_account',
      state: expect.any(String) as string,
      code_challenge: expect.any(String) as string,
      code_challenge_method: 'S256',
    });
  });

  it('creates the account of a new email, with the given name, and goes on where it was asked', async () => {
    const back = await signIn(ana, { from: '/sign-in?returnTo=/privacy', returnTo: '/privacy' });

    expect(back.status).toBe(302);
    expect(back.headers.location).toBe('/privacy');
    expect(back.headers['cache-control']).toBe('no-store');
    expect(back.get('Set-Cookie')).toContainEqual(markSet);
    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@example.com' });
    expect(logged).toEqual([]);
  });

  it('keeps of Google only who the person is: no token, no photo, no address nor browser', async () => {
    await signIn(ana);

    const [account] = await db.select().from(accounts);
    expect(account).toMatchObject({
      providerId: 'google',
      accountId: '1001',
      accessToken: null,
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      scope: null,
    });
    const [user] = await db.select().from(users);
    expect(user).toMatchObject({ image: null, emailVerified: true });
    const [session] = await db.select().from(sessions);
    expect(session).toMatchObject({ ipAddress: '', userAgent: '' });
    expect(await db.$count(verifications)).toBe(0);
  });

  it('still keeps no token once the person signs in again', async () => {
    await signIn(ana);
    await signIn(ana);

    expect(
      await db.select({ token: accounts.accessToken, id: accounts.idToken }).from(accounts),
    ).toEqual([{ token: null, id: null }]);
    expect(await db.$count(users)).toBe(1);
  });

  it('is the same account as the one its email made with a code, which keeps its name', async () => {
    await signedInCookie(auth, 'ana@example.com');
    await db.update(users).set({ name: 'Anita' });

    const back = await signIn(ana);

    expect(await accountOf(back)).toEqual({ name: 'Anita', email: 'ana@example.com' });
    expect(await db.$count(users)).toBe(1);
  });

  it('names an account made with a code that has no name yet, and no other', async () => {
    await signedInCookie(auth, 'ana@example.com');
    await signedInCookie(auth, 'luis@example.com');

    const back = await signIn(ana);

    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@example.com' });
    const [luis] = await db.select().from(users).where(eq(users.email, 'luis@example.com'));
    expect(luis?.name).toBe('');
  });

  it('is the same account after the person changes their email at Google', async () => {
    await signIn(ana);

    const back = await signIn({ ...ana, email: 'ana.nueva@example.com' });

    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@example.com' });
  });

  it.each([
    ['none', undefined],
    ['one too short for an organizer', 'A'],
    ['one too long for an organizer', 'A'.repeat(31)],
  ])('leaves the account without a name when Google gives %s', async (_, given_name) => {
    const back = await signIn({ ...ana, given_name });

    expect(await accountOf(back)).toEqual({ name: '', email: 'ana@example.com' });
  });

  it('proposes the name Google gave for the first event', async () => {
    const back = await signIn(ana);

    const proposed = await request(app)
      .get('/api/me/organizer-name')
      .set('Cookie', cookiesOf(back));

    expect(proposed.body).toEqual({ organizerName: 'Ana' });
  });

  it.each([
    ['without an account', false],
    ['with an account', true],
  ])('refuses an email Google has not verified, %s', async (_, known) => {
    if (known) await signedInCookie(auth, 'ana@example.com');

    const back = await signIn({ ...ana, email_verified: false });

    expect(back.headers.location).toBe('/new#google-sign-in-failed');
    expect(back.get('Set-Cookie')).not.toContainEqual(markSet);
    expect(await accountOf(back)).toBeNull();
    expect(await db.$count(users)).toBe(known ? 1 : 0);
    expect(await db.$count(accounts)).toBe(0);
  });

  it('comes back as it was, query included, when the person gives up at Google', async () => {
    const from = '/sign-in?returnTo=%2Fmy-events&error=x';
    const { address, cookie } = await start({ from, returnTo: '/my-events' });

    const state = new URL(address).searchParams.get('state') ?? '';
    const back = await comeBack(`error=access_denied&state=${state}`, cookie);

    expect(back.status).toBe(302);
    expect(back.headers.location).toBe(from);
    expect(back.get('Set-Cookie')).not.toContainEqual(markSet);
  });

  it('goes on, signed in, at a page whose own query says error', async () => {
    const back = await signIn(ana, { from: '/new', returnTo: '/new?error=x' });

    expect(back.headers.location).toBe('/new?error=x');
    expect(back.get('Set-Cookie')).toContainEqual(markSet);
  });

  it('comes back failed, and logs it, when the database cannot be reached', async () => {
    const closed = new pg.Pool({ connectionString: database.url });
    const unreachable = createAuth({
      db: createDatabase(closed),
      secret,
      baseURL: origin,
      log: (entry) => logged.push(entry),
      google: google.credentials,
    });
    await unreachable.started();
    await closed.end();
    const { address, cookie } = await start();

    const back = await googleSignInOf(unreachable, { log: (entry) => logged.push(entry) }).finish(
      google.allow(address, ana),
      { cookie },
    );

    expect(back).toEqual({
      signedIn: false,
      goTo: '/sign-in#google-sign-in-failed',
      cookies: [],
    });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ level: 'error', message: 'Authentication problem' });
  });

  it('comes back failed, and logs it once, when the session cannot be stored', async () => {
    const { address, cookie } = await start();
    await pool.query('alter table sessions rename to sessions_gone');
    let back: request.Response;
    try {
      back = await comeBack(google.allow(address, ana), cookie);
    } finally {
      await pool.query('alter table sessions_gone rename to sessions');
    }

    expect(back.headers.location).toBe('/sign-in#google-sign-in-failed');
    expect(back.get('Set-Cookie') ?? []).not.toContainEqual(markSet);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ level: 'error', message: 'Authentication problem' });
  });

  it('starts nothing without the credentials of Google', async () => {
    const without = createAuth({ db, secret, baseURL: origin, log: () => undefined });

    await expect(
      googleSignInOf(without, { log: () => undefined }).start(fromWizard),
    ).rejects.toThrow();
  });

  it('comes back failed when Google refuses the code', async () => {
    const { address, cookie } = await start({ from: '/sign-in?a=1&b=2', returnTo: '/my-events' });

    const state = new URL(address).searchParams.get('state') ?? '';
    const back = await comeBack(`code=made-up&state=${state}`, cookie);

    expect(back.headers.location).toBe('/sign-in?a=1&b=2#google-sign-in-failed');
  });

  it('signs in no other browser than the one that started', async () => {
    const { address } = await start();

    const back = await comeBack(google.allow(address, ana), '');

    expect(back.headers.location).toBe('/new#google-sign-in-failed');
    expect(await db.$count(users)).toBe(0);
  });

  it('sends to the sign-in page, failed, whoever comes back from a sign-in that is no more', async () => {
    const { address, cookie } = await start();
    const query = google.allow(address, ana);
    await comeBack(query, cookie);

    const again = await comeBack(query, cookie);
    const nothing = await comeBack('', '');

    expect(again.headers.location).toBe('/sign-in#google-sign-in-failed');
    expect(nothing.headers.location).toBe('/sign-in#google-sign-in-failed');
  });

  it('goes on with nothing of a request to connect the authorization server did not sign', async () => {
    const back = await signIn(ana, {
      from: '/sign-in?client_id=a',
      returnTo: '/my-events',
      connectionRequest: 'client_id=a&sig=b',
    });

    expect(back.headers.location).toBe('/connect');
    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@example.com' });
  });

  it('makes one Google account of qando’s only once, even for two sign-ins at the same time', async () => {
    await signedInCookie(auth, 'ana@example.com');

    await Promise.all([signIn(ana), signIn(ana), signIn(ana)]);

    expect(await db.$count(accounts)).toBe(1);
    expect((await signIn(ana)).headers.location).toBe('/new');
  });
});

function cookiesOf(response: request.Response): string {
  return (response.get('Set-Cookie') ?? []).map((cookie) => cookie.split(';')[0]).join('; ');
}
