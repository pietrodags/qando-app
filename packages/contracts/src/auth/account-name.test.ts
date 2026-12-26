import { describe, expect, it } from 'vitest';
import { changeNameBodySchema, changeNameEndpoint, nameRejectedSchema } from './account-name.js';
import { signedInAccountSchema } from './session.js';

describe('account name contract', () => {
  it('takes the name as typed, for its rule to be checked by the API', () => {
    expect(changeNameBodySchema.parse({ name: ' Ana ' })).toEqual({ name: ' Ana ' });
  });

  it('takes the account the name is meant for, one without a name too', () => {
    const body = { name: 'Ana', ifStill: { name: '', email: 'ana@example.com' } };
    expect(changeNameBodySchema.parse(body)).toEqual(body);
  });

  it.each([
    ['no name at all', {}],
    ['a name that is not text', { name: 7 }],
    ['a field that is not part of the contract', { name: 'Ana', email: 'ana@example.com' }],
    [
      'an account with a field that is not part of the contract',
      { name: 'Ana', ifStill: { name: '', email: 'ana@example.com', id: 'ana' } },
    ],
    ['an account without its email', { name: 'Ana', ifStill: { name: '' } }],
    ['an account without its name', { name: 'Ana', ifStill: { email: 'ana@example.com' } }],
  ])('rejects %s', (_name, body) => {
    expect(changeNameBodySchema.safeParse(body).success).toBe(false);
  });

  it.each(['NAME_MISSING', 'NAME_TOO_SHORT', 'NAME_TOO_LONG'])(
    'says a name refused: %s',
    (code) => {
      const refused = {
        error: { code: 'VALIDATION_FAILED', message: 'The name was rejected', details: [{ code }] },
      };
      expect(nameRejectedSchema.parse(refused)).toEqual(refused);
    },
  );

  it('says the part of a request that breaks the contract', () => {
    const problem = { code: 'INVALID_FIELD', in: 'body', path: ['name'] };
    const refused = {
      error: { code: 'VALIDATION_FAILED', message: 'Broken', details: [problem] },
    };
    expect(nameRejectedSchema.parse(refused)).toEqual(refused);
  });

  it('changes the account of the session, and answers it as the session does', () => {
    expect(changeNameEndpoint.method).toBe('patch');
    expect(changeNameEndpoint.path).toBe('/api/me');
    expect(changeNameEndpoint.responses[200].schema).toBe(signedInAccountSchema);
    expect(Object.keys(changeNameEndpoint.responses)).toEqual(['200', '400', '401', '403', '500']);
  });
});
