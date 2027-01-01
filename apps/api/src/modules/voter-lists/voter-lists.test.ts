import type { VoterList } from '@qando/contracts/voter-lists';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import {
  endedSession,
  testDependencies,
  testSessionCookie,
  testTrustedOrigin,
} from '../../test/test-dependencies.js';
import type { VoterLists } from './voter-lists.js';

const familyId = '5b0f3c1e-8f0a-4c57-9d7e-2f6f3f5f1a11';
const people = (...names: string[]) => names.map((name) => ({ name }));
const family = { name: 'Familia', people: people('Ana', 'Hugo') };

type Refusal = Exclude<Awaited<ReturnType<VoterLists['save']>>, { status: 'saved' }>['status'];

function keptLists({
  kept = [],
  refusing,
  deleting = 'deleted',
}: {
  kept?: readonly VoterList[];
  refusing?: Refusal;
  deleting?: Awaited<ReturnType<VoterLists['delete']>>;
} = {}) {
  const asked: unknown[][] = [];
  const voterLists: VoterLists = {
    of: (accountId) => {
      asked.push(['of', accountId]);
      return Promise.resolve(kept);
    },
    save: (accountId, list, from) => {
      asked.push(['save', accountId, list, from]);
      return Promise.resolve(
        refusing
          ? { status: refusing }
          : { status: 'saved', list: { ...list, id: `${list.id} as kept`, version: 'v2' } },
      );
    },
    delete: (accountId, listId) => {
      asked.push(['delete', accountId, listId]);
      return Promise.resolve(deleting);
    },
  };
  return { asked, voterLists };
}

interface Sender {
  session?: string;
  origin?: string;
}

const from = (
  sent: request.Test,
  { session = 'ana', origin = testTrustedOrigin }: Sender = {},
): request.Test => sent.set('Cookie', `${testSessionCookie}=${session}`).set('Origin', origin);

const asking = (voterLists: VoterLists) =>
  request(createApp({ ...testDependencies(), voterLists }));

const save = (
  voterLists: VoterLists,
  body: object,
  { id = familyId, ...sender }: Sender & { id?: string } = {},
) => from(asking(voterLists).put(`/api/me/voter-lists/${id}`), sender).send(body);

const remove = (
  voterLists: VoterLists,
  { id = familyId, ...sender }: Sender & { id?: string } = {},
) => from(asking(voterLists).delete(`/api/me/voter-lists/${id}`), sender);

describe('GET /api/me/voter-lists', () => {
  it('answers the lists of the account and their people in alphabetical order, never cached', async () => {
    const padelId = '7c1d5a0e-3b1f-4d8a-8a55-0d8f2f2b7c22';
    const { asked, voterLists } = keptLists({
      kept: [
        { id: familyId, name: 'Familia', people: people('Luis', 'Álvaro', 'Hugo'), version: 'v1' },
        { id: padelId, name: 'Equipo de pádel', people: people('Marta'), version: 'v7' },
      ],
    });

    const response = await from(asking(voterLists).get('/api/me/voter-lists'));

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual([
      { id: padelId, name: 'Equipo de pádel', people: people('Marta'), version: 'v7' },
      { id: familyId, name: 'Familia', people: people('Álvaro', 'Hugo', 'Luis'), version: 'v1' },
    ]);
    expect(asked).toEqual([['of', 'ana']]);
  });

  it('sorts the numbers in the names by their value', async () => {
    const { voterLists } = keptLists({
      kept: [{ id: familyId, name: 'Boda', people: people('Mesa 10', 'Mesa 2'), version: 'v1' }],
    });

    const response = await from(asking(voterLists).get('/api/me/voter-lists'));

    expect(response.body).toEqual([
      { id: familyId, name: 'Boda', people: people('Mesa 2', 'Mesa 10'), version: 'v1' },
    ]);
  });

  it('answers none to an account that keeps none', async () => {
    const response = await from(asking(keptLists().voterLists).get('/api/me/voter-lists'));

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('refuses a session that ended', async () => {
    const { asked, voterLists } = keptLists();

    const response = await from(asking(voterLists).get('/api/me/voter-lists'), {
      session: endedSession,
    });

    expect(response.status).toBe(401);
    expect(asked).toEqual([]);
  });
});

describe('PUT /api/me/voter-lists/:id', () => {
  it('keeps the list for the account, its names trimmed and each person once, and answers it as it is kept, in alphabetical order, never cached', async () => {
    const { asked, voterLists } = keptLists();

    const response = await save(voterLists, {
      name: ' Familia ',
      people: people(' Luis', 'Ana', 'luis', 'Hugo'),
    });

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      id: `${familyId} as kept`,
      name: 'Familia',
      people: people('Ana', 'Hugo', 'Luis'),
      version: 'v2',
    });
    expect(asked).toEqual([
      [
        'save',
        'ana',
        { id: familyId, name: 'Familia', people: people('Luis', 'Ana', 'Hugo') },
        undefined,
      ],
    ]);
  });

  it('says the version the page started from', async () => {
    const { asked, voterLists } = keptLists();

    await save(voterLists, { ...family, version: 'v1' });

    expect(asked).toEqual([['save', 'ana', { id: familyId, ...family }, 'v1']]);
  });

  it('refuses a list that breaks its rules, telling every one and keeping nothing', async () => {
    const { asked, voterLists } = keptLists();

    const response = await save(voterLists, { name: ' ', people: people('Ana', 'H') });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The list was rejected',
        details: [{ code: 'LIST_NAME_MISSING' }, { code: 'NAME_TOO_SHORT', index: 1 }],
      },
    });
    expect(asked).toEqual([]);
  });

  it.each([
    ['a body', { ...family, people: ['Ana'] }, familyId, 'body', ['people', 0]],
    ['an ID', family, 'familia', 'path', ['id']],
  ])(
    'refuses %s that breaks the contract, naming the part',
    async (_case, body, id, place, path) => {
      const { asked, voterLists } = keptLists();

      const response = await save(voterLists, body, { id });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: { code: 'VALIDATION_FAILED', details: [{ code: 'INVALID_FIELD', in: place, path }] },
      });
      expect(asked).toEqual([]);
    },
  );

  it.each([
    [
      'one more than the account can keep',
      'too-many',
      { code: 'TOO_MANY_LISTS', message: 'The account keeps as many lists as it can' },
    ],
    [
      'one of another account',
      'of-another-account',
      { code: 'LIST_OF_ANOTHER_ACCOUNT', message: 'The list belongs to another account' },
    ],
    [
      'one that has changed since the page read it',
      'changed',
      { code: 'LIST_CHANGED', message: 'The list is no longer the one the request changes' },
    ],
  ] as const)('refuses %s', async (_case, refusing, error) => {
    const response = await save(keptLists({ refusing }).voterLists, family);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { ...error, details: [] } });
  });

  it('reads the longest list, of names in letters of four bytes, and nothing much larger', async () => {
    const { asked, voterLists } = keptLists();
    const longest = Array.from({ length: 300 }, (_, index) => ({
      name: `${100 + index}${'🐶'.repeat(27)}`,
    }));

    const read = await save(voterLists, { name: '🐶'.repeat(50), people: longest });
    const tooLarge = await save(voterLists, { ...family, name: 'n'.repeat(64 * 1024) });

    expect(read.status).toBe(200);
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body).toMatchObject({ error: { message: 'The request is malformed' } });
    expect(asked).toHaveLength(1);
  });

  it('refuses a session that ended', async () => {
    const { asked, voterLists } = keptLists();

    const response = await save(voterLists, family, { session: endedSession });

    expect(response.status).toBe(401);
    expect(asked).toEqual([]);
  });

  it('refuses the session sent from a page of another site', async () => {
    const { asked, voterLists } = keptLists();

    const response = await save(voterLists, family, { origin: 'https://evil.example' });

    expect(response.status).toBe(403);
    expect(asked).toEqual([]);
  });
});

describe('DELETE /api/me/voter-lists/:id', () => {
  it('deletes the list of the account, never cached', async () => {
    const { asked, voterLists } = keptLists();

    const response = await remove(voterLists);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ deleted: true });
    expect(asked).toEqual([['delete', 'ana', familyId]]);
  });

  it('does not say deleted a list of another account', async () => {
    const response = await remove(keptLists({ deleting: 'of-another-account' }).voterLists);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: 'LIST_OF_ANOTHER_ACCOUNT',
        message: 'The list belongs to another account',
        details: [],
      },
    });
  });

  it('refuses an ID that breaks the contract, naming it', async () => {
    const { asked, voterLists } = keptLists();

    const response = await remove(voterLists, { id: 'familia' });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: { details: [{ code: 'INVALID_FIELD', in: 'path', path: ['id'] }] },
    });
    expect(asked).toEqual([]);
  });

  it('refuses a session that ended', async () => {
    const { asked, voterLists } = keptLists();

    const response = await remove(voterLists, { session: endedSession });

    expect(response.status).toBe(401);
    expect(asked).toEqual([]);
  });

  it('refuses the session sent from a page of another site', async () => {
    const { asked, voterLists } = keptLists();

    const response = await remove(voterLists, { origin: 'https://evil.example' });

    expect(response.status).toBe(403);
    expect(asked).toEqual([]);
  });
});
