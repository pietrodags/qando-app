import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorBoundary } from '../../http/error-boundary.js';
import type { Sessions } from '../../http/session.js';
import { markCleared, markSet } from '../../test/signed-in-mark.js';
import { testSessionCookie, testSessions } from '../../test/test-dependencies.js';
import { sessionRouter } from './session.js';

const renewed = ['qando.session_token=later; Max-Age=7776000; Path=/; HttpOnly; SameSite=Lax'];

function readSessions(fail = false): Sessions & { reads: number } {
  const sessions: Sessions & { reads: number } = {
    ...testSessions,
    reads: 0,
    read: async (headers) => {
      sessions.reads += 1;
      if (fail) throw new Error('database down');
      const read = await testSessions.read(headers);
      return headers.cookie?.split('; ').includes(`${testSessionCookie}=ana`)
        ? {
            account: { id: 'account-1', name: 'Ana', email: 'ana@example.com' },
            renewedCookies: renewed,
          }
        : read;
    },
  };
  return sessions;
}

function appWith(sessions: Sessions, logged: unknown[] = []) {
  return express()
    .set('trust proxy', true)
    .use(sessionRouter(sessions))
    .use(errorBoundary((entry) => logged.push(entry)));
}

describe('GET /api/auth/session', () => {
  it('answers the name and the email of the account signed in, never its ID', async () => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('Cookie', `${testSessionCookie}=ana`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Ana', email: 'ana@example.com' });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('sends back the cookie renewed while the session was read', async () => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('Cookie', `${testSessionCookie}=ana`);

    expect(response.headers['set-cookie']).toEqual([...renewed, markSet]);
  });

  it('marks the browser as signed in, for its pages to read, over HTTPS alone where qando is', async () => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('X-Forwarded-Proto', 'https')
      .set('Cookie', `${testSessionCookie}=ana`);

    expect(response.headers['set-cookie']).toContainEqual(
      expect.stringMatching(/^qando\.signed_in=[\w-]{22}; .*; Secure; SameSite=Lax$/),
    );
  });

  it.each([
    ['', 'dGhlIG1hcmsgb2YgYW5h_-'],
    ['a=b; ', 'dGhlIG1hcmsgb2YgYW5h_-'],
    // The mark of a sign-in made with an earlier version.
    ['', '1'],
  ])('leaves its mark as the browser has it: %s%s', async (before, mark) => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('Cookie', `${before}qando.signed_in=${mark}; ${testSessionCookie}=ana`);

    expect(response.headers['set-cookie']).toEqual([
      ...renewed,
      expect.stringMatching(
        new RegExp(`^qando\\.signed_in=${mark}; Max-Age=7776000; Path=/; .*; SameSite=Lax$`),
      ),
    ]);
  });

  it.each([
    'other.qando.signed_in=dGhlIG1hcmsgb2YgYW5h_-',
    'qando.signed_in.other=dGhlIG1hcmsgb2YgYW5h_-',
    'qando.signed_in=',
    'qando.signed_in=not a mark',
  ])('takes no other cookie for its mark: %s', async (cookie) => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('Cookie', `${cookie}; ${testSessionCookie}=ana`);

    expect(response.headers['set-cookie']).toEqual([...renewed, markSet]);
    expect(response.headers['set-cookie']?.at(-1)).not.toContain('dGhlIG1hcmsgb2YgYW5h_-');
  });

  it('answers null to a browser without a session, reading nothing', async () => {
    const sessions = readSessions();

    const response = await request(appWith(sessions)).get('/api/auth/session');

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(sessions.reads).toBe(0);
  });

  it.each([
    ['without a session', 'qando.signed_in=1'],
    ['whose session ended', `qando.signed_in=1; ${testSessionCookie}=ended`],
  ])('takes the mark from a browser %s', async (_name, cookie) => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('Cookie', cookie);

    expect(response.headers['set-cookie']).toEqual([markCleared]);
  });

  it('answers null to a session that expired or was signed out', async () => {
    const response = await request(appWith(readSessions()))
      .get('/api/auth/session')
      .set('Cookie', `${testSessionCookie}=ended`);

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
  });

  it('answers 500, never stored, when the session cannot be read', async () => {
    const logged: unknown[] = [];

    const response = await request(appWith(readSessions(true), logged))
      .get('/api/auth/session')
      .set('Cookie', `${testSessionCookie}=ana`);

    expect(response.status).toBe(500);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(logged).toHaveLength(1);
  });
});
