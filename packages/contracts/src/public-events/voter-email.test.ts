import { describe, expect, it } from 'vitest';
import {
  accountVoteEndpoint,
  accountVoteSchema,
  confirmEmailBodySchema,
  confirmEmailEndpoint,
  emailConfirmedSchema,
  emailRefusedSchema,
  sendVoterCodeEndpoint,
  voterCodeBodySchema,
} from './voter-email.js';

const july6 = '0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c11';

describe('voter code body', () => {
  it('takes an email, trimmed and in lower case', () => {
    expect(voterCodeBodySchema.parse({ email: ' Eva@Example.com ' })).toEqual({
      email: 'eva@example.com',
    });
  });

  it.each([
    ['no email', {}],
    ['a text that is not an email', { email: 'eva' }],
    ['a field it does not know', { email: 'eva@example.com', name: 'Eva' }],
  ])('rejects %s', (_case, body) => {
    expect(voterCodeBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('confirm email body', () => {
  it('takes the email with the code sent to it', () => {
    expect(confirmEmailBodySchema.parse({ email: ' Eva@Example.com', code: '482915' })).toEqual({
      email: 'eva@example.com',
      code: '482915',
    });
  });

  it('takes the email alone, for whoever is signed in with it', () => {
    expect(confirmEmailBodySchema.parse({ email: 'eva@example.com' })).toEqual({
      email: 'eva@example.com',
    });
  });

  it.each([
    ['a code of 5 digits', { email: 'eva@example.com', code: '48291' }],
    ['a code alone', { code: '482915' }],
    ['a field it does not know', { email: 'eva@example.com', code: '482915', name: 'Eva' }],
  ])('rejects %s', (_case, body) => {
    expect(confirmEmailBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('email confirmed', () => {
  it('carries the vote the email has in the event', () => {
    const answer = { vote: { name: 'Eva', votes: { [july6]: 'preferred' } } };
    expect(emailConfirmedSchema.parse(answer)).toEqual(answer);
  });

  it('says that the email has not voted', () => {
    expect(emailConfirmedSchema.parse({ vote: null })).toEqual({ vote: null });
    expect(emailConfirmedSchema.safeParse({}).success).toBe(false);
  });
});

describe('email refused', () => {
  const refusal = (code: string, extra: object = {}) => ({
    error: { code, message: 'No', details: [], ...extra },
  });

  it.each([
    ['a wrong code with the tries left', refusal('WRONG_CODE', { attemptsLeft: 4 })],
    ['an expired code', refusal('CODE_EXPIRED')],
    ['a void code', refusal('TOO_MANY_ATTEMPTS')],
    [
      'a token that confirmed another email',
      refusal('VALIDATION_FAILED', { details: [{ code: 'VOTE_TOKEN_TAKEN' }] }),
    ],
    [
      'a request that breaks the contract',
      refusal('VALIDATION_FAILED', {
        details: [{ code: 'INVALID_FIELD', in: 'body', path: ['email'] }],
      }),
    ],
  ])('tells %s', (_case, body) => {
    expect(emailRefusedSchema.parse(body)).toEqual(body);
  });
});

describe('the endpoints of the voter’s email', () => {
  it('send and confirm under the event’s link', () => {
    expect(
      [sendVoterCodeEndpoint, confirmEmailEndpoint].map(({ method, path }) => [method, path]),
    ).toEqual([
      ['post', '/api/public/events/{id}/voter-code'],
      ['post', '/api/public/events/{id}/voter-email'],
    ]);
  });

  it('confirms for the token of the vote', () => {
    expect(confirmEmailEndpoint.headers.safeParse({}).success).toBe(false);
  });
});

describe('account vote', () => {
  const evas = { name: 'Eva', votes: { [july6]: 'preferred' } };

  it.each([
    ['the vote it has', evas],
    ['no vote', null],
  ])('says whose the session is, with %s', (_case, vote) => {
    const answer = { email: 'eva@example.com', vote };
    expect(accountVoteSchema.parse(answer)).toEqual(answer);
  });

  it.each([
    ['email', { vote: null }],
    ['vote', { email: 'eva@example.com' }],
  ])('is never without its %s', (_field, answer) => {
    expect(accountVoteSchema.safeParse(answer).success).toBe(false);
  });

  it('is read under the event, with no body and no token', () => {
    expect(accountVoteEndpoint.method).toBe('get');
    expect(accountVoteEndpoint.path).toBe('/api/public/events/{id}/account-vote');
    expect(accountVoteEndpoint).not.toHaveProperty('headers');
  });
});
