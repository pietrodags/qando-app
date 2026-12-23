import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { accounts, sessions, users, verifications } from '../../db/schema.js';
import { askToConnect, publishedApplications } from '../../test/published-application.js';
import { startFakeGoogle, type FakeGoogle, type GooglePerson } from '../../test/fake-google.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import { signedInCookie } from '../../test/signed-in-cookie.js';
import { markSet } from '../../test/signed-in-mark.js';
import { testDependencies } from '../../test/test-dependencies.js';
import { createNewEvents } from '../events/new-events-repository.js';
import {
  authorizationServerOf,
  createAuth,
  googleSignInOf,
  sessionsOf,
  type Auth,
  type AuthLogEntry,
} from './auth.js';

const origin = 'http://localhost:4200';
const secret = 'test-secret-for-the-integration-tests-only-0123456789';

const ana: GooglePerson = {
  sub: '1001',
  email: 'Ana@Gmail.com',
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
  const applications = publishedApplications();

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
      fetchApplicationDocument: applications.fetch,
    });
    app = createApp({
      ...testDependencies(),
      authorizationServer: authorizationServerOf(auth),
      sessions: sessionsOf(auth),
      googleSignIn: googleSignInOf(auth, { log: (entry) => logged.push(entry) }),
      newEvents: createNewEvents(db, () => new Date()),
    });
  });

  afterEach(async () => {
    google.answerWith(undefined);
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
    expect(`${at}${pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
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
    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@gmail.com' });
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
    await signedInCookie(auth, 'ana@gmail.com');
    await db.update(users).set({ name: 'Anita' });

    const back = await signIn(ana);

    expect(await accountOf(back)).toEqual({ name: 'Anita', email: 'ana@gmail.com' });
    expect(await db.$count(users)).toBe(1);
  });

  it('names an account made with a code that has no name yet, and no other', async () => {
    await signedInCookie(auth, 'ana@gmail.com');
    await signedInCookie(auth, 'luis@example.com');

    const back = await signIn(ana);

    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@gmail.com' });
    const [luis] = await db.select().from(users).where(eq(users.email, 'luis@example.com'));
    expect(luis?.name).toBe('');
  });

  it('is the same account after the person changes their email at Google, whatever the new one', async () => {
    await signIn(ana);
    await signedInCookie(auth, 'ana@empresa.example');

    const back = await signIn({ ...ana, email: 'ana@empresa.example' });

    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@gmail.com' });
  });

  it.each([
    ['none', undefined],
    ['one too short for an organizer', 'A'],
    ['one too long for an organizer', 'A'.repeat(31)],
  ])('leaves the account without a name when Google gives %s', async (_, given_name) => {
    const back = await signIn({ ...ana, given_name });

    expect(await accountOf(back)).toEqual({ name: '', email: 'ana@gmail.com' });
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
    if (known) await signedInCookie(auth, 'ana@gmail.com');

    const back = await signIn({ ...ana, email_verified: false });

    expect(back.headers.location).toBe('/new#google-email-not-vouched');
    expect(back.get('Set-Cookie')).not.toContainEqual(markSet);
    expect(await accountOf(back)).toBeNull();
    expect(await db.$count(users)).toBe(known ? 1 : 0);
    expect(await db.$count(accounts)).toBe(0);
  });

  it.each([
    ['of Gmail in another of its names', { email: 'ana@googlemail.com' }],
    ['of a company that uses Google', { email: 'ana@empresa.example', hd: 'empresa.example' }],
  ])('takes an email %s', async (_, said) => {
    await signedInCookie(auth, said.email);

    const back = await signIn({ ...ana, ...said });

    expect(await accountOf(back)).toEqual({ name: 'Ana', email: said.email });
    expect(await db.$count(users)).toBe(1);
  });

  it.each([
    ['without an account', 'ana@empresa.example', false],
    ['with an account', 'ana@empresa.example', true],
    ['that only looks like one of Gmail', 'ana@notgmail.com', false],
    ['with Gmail’s name before its own', 'ana@gmail.com.example', false],
  ])('leaves to the code an email Google does not answer for, %s', async (_, email, known) => {
    if (known) await signedInCookie(auth, email);

    const back = await signIn({ ...ana, email });

    expect(back.headers.location).toBe('/new#google-email-not-vouched');
    expect(back.get('Set-Cookie')).not.toContainEqual(markSet);
    expect(await accountOf(back)).toBeNull();
    expect(await db.$count(users)).toBe(known ? 1 : 0);
    expect(await db.$count(accounts)).toBe(0);
    expect(logged).toEqual([]);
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

  it.each([
    ['whose own query says error', '/new?error=x', '/new?error=x'],
    ['that is the consent page with an error', '/connect?error=x', '/connect?error=x'],
    [
      'made to look like a sign-in given up',
      '/api/auth/not-signed-in?from=https://other.example/&error=access_denied',
      '/api/auth/not-signed-in?from=https://other.example/&error=access_denied',
    ],
    ['with a character no header can carry', '/new?x=€', '/new?x=%E2%82%AC'],
    ['with a line break', '/new?x=a\nb', '/new?x=a%0Ab'],
  ])('goes on, signed in, at a page %s', async (_, returnTo, location) => {
    const back = await signIn(ana, { from: '/new', returnTo });

    expect(back.headers.location).toBe(location);
    expect(back.get('Set-Cookie')).toContainEqual(markSet);
    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@gmail.com' });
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
    expect(logged).toEqual([]);
  });

  it.each([
    [
      'the secret is no longer the one Google holds',
      { status: 401, body: '{"error":"invalid_client"}' },
      'invalid_client',
    ],
    ['Google fails', { status: 503, body: '<html>' }, 'HTTP 503'],
    ['Google says nothing', 'silence', undefined],
  ] as const)('comes back failed, and logs it once, when %s', async (_, answer, code) => {
    const { address, cookie } = await start();
    google.answerWith(answer);

    const back = await comeBack(google.allow(address, ana), cookie);

    expect(back.headers.location).toBe('/new#google-sign-in-failed');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ level: 'error', message: 'Authentication problem' });
    expect(logged[0]?.code).toBe(code);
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
    const madeUp = await comeBack('code=a&state=b', 'qando.state=c');
    const unstorable = await comeBack('code=a&state=%00', '');

    expect(again.headers.location).toBe('/sign-in#google-sign-in-failed');
    expect(madeUp.headers.location).toBe('/sign-in#google-sign-in-failed');
    expect(unstorable.headers.location).toBe('/sign-in#google-sign-in-failed');
    expect(nothing.headers.location).toBe('/sign-in#google-sign-in-failed');
    expect(logged).toEqual([]);
  });

  it('comes back with one fragment to a page that already had one', async () => {
    const from = '/sign-in?a=1#google-sign-in-failed';

    const back = await signIn({ ...ana, email_verified: false }, { from, returnTo: '/my-events' });

    expect(back.headers.location).toBe('/sign-in?a=1#google-email-not-vouched');
  });

  it('leaves out whoever had the email before, once its new holder signs in', async () => {
    const before = { ...ana, email: 'ana@empresa.example', hd: 'empresa.example' };
    await signIn(before);
    await signIn({ ...before, sub: '2002' });

    const back = await signIn({ ...before, email: 'ana.antes@empresa.example' });

    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana.antes@empresa.example' });
    const holders = await db
      .select({ email: users.email, google: accounts.accountId })
      .from(accounts)
      .innerJoin(users, eq(users.id, accounts.userId))
      .orderBy(accounts.accountId);
    expect(holders).toEqual([
      { email: 'ana.antes@empresa.example', google: '1001' },
      { email: 'ana@empresa.example', google: '2002' },
    ]);
  });

  it.each([
    ['of nobody', false],
    ['of somebody else', true],
  ])(
    'opens no account by an email %s when the linked one is deleted meanwhile',
    async (_, known) => {
      await signIn(ana);
      if (known) await signedInCookie(auth, 'luis@empresa.example');
      const { address, cookie } = await start();
      // The sign-in names the account linked, and this deletes it as that is stored.
      await db.update(users).set({ name: '' }).where(eq(users.email, 'ana@gmail.com'));
      await pool.query(`
      create function delete_linked() returns trigger language plpgsql as $$
        begin delete from users where email = 'ana@gmail.com'; return null; end $$;
      create constraint trigger delete_linked after update on users deferrable initially deferred
        for each row execute function delete_linked();
    `);
      try {
        const back = await comeBack(
          google.allow(address, { ...ana, email: 'luis@empresa.example' }),
          cookie,
        );

        expect(back.headers.location).toBe('/new#google-sign-in-failed');
        expect(await accountOf(back)).toBeNull();
        expect(await db.$count(accounts)).toBe(0);
        expect(await db.$count(users)).toBe(known ? 1 : 0);
      } finally {
        await pool.query('drop trigger delete_linked on users; drop function delete_linked()');
      }
    },
  );

  it('goes on with the request to connect that opened the sign-in page', async () => {
    const claude = applications.publish('Claude');
    const { answer } = await askToConnect(app, { application: claude, origin });
    const from = String(answer.headers.location);

    const back = await signIn(ana, {
      from,
      returnTo: '/my-events',
      connectionRequest: from.slice(from.indexOf('?') + 1),
    });

    const goesOn = String(back.headers.location);
    expect(goesOn).toMatch(/^\/api\/auth\/oauth2\/authorize\?/);
    const asked = await request(app).get(goesOn).set('Cookie', cookiesOf(back));
    expect(asked.headers.location).toMatch(/^\/connect\?/);
  });

  it('goes on with nothing of a request to connect the authorization server did not sign', async () => {
    const back = await signIn(ana, {
      from: '/sign-in?client_id=a',
      returnTo: '/my-events',
      connectionRequest: 'client_id=a&sig=b',
    });

    expect(back.headers.location).toBe('/connect');
    expect(await accountOf(back)).toEqual({ name: 'Ana', email: 'ana@gmail.com' });
  });

  it.each([
    ['of a new email', false],
    ['of an email with an account', true],
  ])('signs in every one of several first sign-ins at once, %s', async (_, known) => {
    if (known) await signedInCookie(auth, 'ana@gmail.com');

    const backs = await Promise.all([signIn(ana), signIn(ana), signIn(ana)]);

    expect(backs.map((back) => String(back.headers.location))).toEqual(['/new', '/new', '/new']);
    expect(await db.$count(accounts)).toBe(1);
    expect(await db.$count(users)).toBe(1);
  });
});

function cookiesOf(response: request.Response): string {
  return (response.get('Set-Cookie') ?? []).map((cookie) => cookie.split(';')[0]).join('; ');
}
