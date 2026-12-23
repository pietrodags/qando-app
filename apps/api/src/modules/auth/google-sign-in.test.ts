import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { markSet } from '../../test/signed-in-mark.js';
import { testDependencies, testTrustedOrigin } from '../../test/test-dependencies.js';
import type { GoogleReturn, GoogleSignIn } from './google-sign-in.js';

const atGoogle = 'https://accounts.google.com/o/oauth2/v2/auth?state=a';
const body = { from: '/sign-in', returnTo: '/my-events' };

function fakeGoogleSignIn(back: Partial<GoogleReturn> = {}) {
  const started: unknown[] = [];
  const finished: { query: string; cookie: string | undefined }[] = [];
  const googleSignIn: GoogleSignIn = {
    start: (asked) => {
      started.push(asked);
      return Promise.resolve({ continueTo: atGoogle, cookies: ['qando.state=a; Path=/'] });
    },
    finish: (query, headers) => {
      finished.push({ query, cookie: headers.cookie });
      return Promise.resolve({ signedIn: true, goTo: '/my-events', cookies: ['b=c'], ...back });
    },
  };
  const app = createApp({ ...testDependencies(), googleSignIn });
  return { app, started, finished };
}

type App = ReturnType<typeof createApp>;

const start = (app: App, sent: object = body, origin = testTrustedOrigin) =>
  request(app).post('/api/auth/google').set('Origin', origin).send(sent);

describe('POST /api/auth/google', () => {
  it('answers the address at Google and leaves what ties the sign-in to the browser', async () => {
    const { app, started } = fakeGoogleSignIn();

    const response = await start(app, { ...body, connectionRequest: 'client_id=a&sig=b' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ continueTo: atGoogle });
    expect(response.get('Set-Cookie')).toEqual(['qando.state=a; Path=/']);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(started).toEqual([{ ...body, connectionRequest: 'client_id=a&sig=b' }]);
  });

  it('starts nothing for a request that breaks the contract', async () => {
    const { app, started } = fakeGoogleSignIn();

    const response = await start(app, { ...body, returnTo: 'https://other.example/' });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    expect(started).toEqual([]);
  });

  it('starts nothing for a page of another site', async () => {
    const { app, started } = fakeGoogleSignIn();

    const response = await start(app, body, 'https://other.example');

    expect(response.status).toBe(403);
    expect(started).toEqual([]);
  });

  it('takes the longest request to connect a sign-in page is opened with', async () => {
    const { app } = fakeGoogleSignIn();
    const connectionRequest = `client_id=${'a'.repeat(17_000)}`;

    const response = await start(app, {
      from: `/sign-in?${connectionRequest}`,
      returnTo: '/my-events',
      connectionRequest,
    });

    expect(response.status).toBe(200);
  });

  it('starts 60 sign-ins an hour from one address', async () => {
    const { app } = fakeGoogleSignIn();
    for (let sent = 0; sent < 60; sent += 1) await start(app);

    const refused = await start(app);

    expect(refused.status).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(3500);
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(3600);
  });
});

describe('GET /api/auth/callback/google', () => {
  it('sends the browser on, signed in', async () => {
    const { app, finished } = fakeGoogleSignIn();

    const response = await request(app)
      .get('/api/auth/callback/google?code=a%2Fb&state=c')
      .set('Cookie', 'qando.state=a');

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('/my-events');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.get('Set-Cookie')).toEqual(['b=c', markSet]);
    expect(finished).toEqual([{ query: 'code=a%2Fb&state=c', cookie: 'qando.state=a' }]);
  });

  it('marks nobody as signed in when the sign-in did not end well', async () => {
    const { app } = fakeGoogleSignIn({ signedIn: false, goTo: '/new' });

    const response = await request(app).get('/api/auth/callback/google');

    expect(response.headers.location).toBe('/new');
    expect(response.get('Set-Cookie')).toEqual(['b=c']);
  });

  it('takes 60 a minute from one address', async () => {
    const { app } = fakeGoogleSignIn();
    for (let sent = 0; sent < 60; sent += 1) await request(app).get('/api/auth/callback/google');

    const refused = await request(app).get('/api/auth/callback/google');

    expect(refused.status).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(60);
  });
});
