import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import {
  endedSession,
  testDependencies,
  testSessionCookie,
  testTrustedOrigin,
} from '../../test/test-dependencies.js';
import type { AccountNames } from './account-name.js';

function storedNames() {
  const changed: Parameters<AccountNames['change']>[] = [];
  const accountNames: AccountNames = {
    change: (...change) => {
      changed.push(change);
      const [accountId, name] = change;
      return Promise.resolve({ name, email: `${accountId}@example.com` });
    },
  };
  return { changed, accountNames };
}

const change = (
  accountNames: AccountNames,
  body: object | string,
  { session = 'ana', origin = testTrustedOrigin }: { session?: string; origin?: string } = {},
) =>
  request(createApp({ ...testDependencies(), accountNames }))
    .patch('/api/me')
    .set('Cookie', `${testSessionCookie}=${session}`)
    .set('Origin', origin)
    .type('json')
    .send(body);

describe('PATCH /api/me', () => {
  it('gives the account of the session the name, trimmed, and answers the account, never cached', async () => {
    const { changed, accountNames } = storedNames();

    const response = await change(accountNames, { name: '  Ana María ' });

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ name: 'Ana María', email: 'ana@example.com' });
    expect(changed).toEqual([['ana', 'Ana María', undefined]]);
  });

  it('gives it only to the account the page says, as it was there', async () => {
    const { changed, accountNames } = storedNames();
    const ifStill = { name: '', email: 'ana@example.com' };

    const response = await change(accountNames, { name: ' Ana ', ifStill });

    expect(response.status).toBe(200);
    expect(changed).toEqual([['ana', 'Ana', ifStill]]);
  });

  it.each([
    ['of spaces', '   ', 'NAME_MISSING'],
    ['of one letter', ' A ', 'NAME_TOO_SHORT'],
    ['of 31 letters', 'n'.repeat(31), 'NAME_TOO_LONG'],
  ])('refuses a name %s, changing nothing', async (_case, name, code) => {
    const { changed, accountNames } = storedNames();

    const response = await change(accountNames, { name });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'VALIDATION_FAILED', message: 'The name was rejected', details: [{ code }] },
    });
    expect(changed).toEqual([]);
  });

  it('refuses a body that breaks the contract, naming the part', async () => {
    const { changed, accountNames } = storedNames();

    const response = await change(accountNames, { name: 7 });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: {
        code: 'VALIDATION_FAILED',
        details: [{ code: 'INVALID_FIELD', in: 'body', path: ['name'] }],
      },
    });
    expect(changed).toEqual([]);
  });

  it('reads no body larger than two names and an email need', async () => {
    const { changed, accountNames } = storedNames();
    const longestName = '👩🏽‍❤️‍💋‍👩🏽'.repeat(30);
    const longestEmail = `${'e'.repeat(242)}@example.com`;

    const longest = await change(accountNames, {
      name: longestName,
      ifStill: { name: longestName, email: longestEmail },
    });
    const tooLarge = await change(accountNames, { name: 'n'.repeat(4096) });

    expect(longest.status).toBe(200);
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body).toMatchObject({ error: { message: 'The request is malformed' } });
    expect(changed).toHaveLength(1);
  });

  it('refuses a session that ended', async () => {
    const { changed, accountNames } = storedNames();

    const response = await change(accountNames, { name: 'Ana' }, { session: endedSession });

    expect(response.status).toBe(401);
    expect(changed).toEqual([]);
  });

  it('refuses the session sent from a page of another site', async () => {
    const { changed, accountNames } = storedNames();

    const response = await change(
      accountNames,
      { name: 'Ana' },
      { origin: 'https://evil.example' },
    );

    expect(response.status).toBe(403);
    expect(changed).toEqual([]);
  });
});
