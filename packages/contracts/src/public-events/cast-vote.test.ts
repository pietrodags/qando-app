import { describe, expect, it } from 'vitest';
import {
  alreadyVotedSchema,
  castConflictSchema,
  castForbiddenSchema,
  castVoteBodySchema,
  castVoteEndpoint,
  castVoteHeadersSchema,
  emailNotConfirmedSchema,
  notOnTheListSchema,
  voteConflictSchema,
  voteRejectedSchema,
  votingClosedSchema,
} from './cast-vote.js';
import { optionsChangedSchema } from './public-event.js';

const july6 = '0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c11';
const july10 = '5d1e8a90-7c3b-4e2f-8a61-2b9c0d4e6f73';

describe('vote token', () => {
  it('travels in the X-Vote-Token header, read by Express in lower case', () => {
    const token = 'kQ7vZ2xT9bLm4Np0Rs8wYA';
    expect(castVoteHeadersSchema.parse({ 'x-vote-token': token, host: 'qando.app' })).toEqual({
      'x-vote-token': token,
    });
    expect(castVoteHeadersSchema.safeParse({}).success).toBe(false);
  });
});

describe('cast vote body', () => {
  it('takes the name and one state per option', () => {
    const body = { name: 'Luis', votes: { [july6]: 'available', [july10]: 'preferred' } };
    expect(castVoteBodySchema.parse(body)).toEqual(body);
  });

  it('takes no name, for anonymous events', () => {
    const body = { votes: { [july6]: 'unavailable' } };
    expect(castVoteBodySchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an unknown state', { name: 'Luis', votes: { [july6]: 'maybe' } }],
    ['a name that is not text', { name: 7, votes: { [july6]: 'available' } }],
    ['no votes', { name: 'Luis' }],
    ['fields the contract does not have', { name: 'Luis', votes: {}, email: 'l@example.com' }],
    ['no body', undefined],
  ])('rejects %s', (_case, body) => {
    expect(castVoteBodySchema.safeParse(body).success).toBe(false);
  });

  it('leaves the options answered to the vote validation', () => {
    expect(castVoteBodySchema.safeParse({ votes: {} }).success).toBe(true);
    expect(castVoteBodySchema.safeParse({ votes: { 'not-an-option': 'available' } }).success).toBe(
      true,
    );
  });
});

describe('cast vote errors', () => {
  const rejected = (details: unknown[]) => ({
    error: { code: 'VALIDATION_FAILED', message: 'The vote was rejected', details },
  });

  it('lists every problem of the vote in the details', () => {
    const body = rejected([
      { code: 'NAME_TOO_SHORT' },
      { code: 'OPTION_MISSING', optionId: july6 },
      { code: 'SEVERAL_PREFERRED', optionIds: [july6, july10] },
      { code: 'NAME_TOO_LONG' },
      { code: 'NAME_NOT_ALLOWED' },
      { code: 'VOTE_TOKEN_TAKEN' },
      { code: 'INVALID_FIELD', in: 'body', path: ['votes', july6] },
      { code: 'INVALID_FIELD', in: 'header', path: ['x-vote-token'] },
    ]);
    expect(voteRejectedSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an unknown problem', { code: 'TOO_LATE' }],
    ['a missing option without its ID', { code: 'OPTION_MISSING' }],
    ['an option that is not the event’s', { code: 'OPTION_UNKNOWN', optionId: july6 }],
    ['a field in an unknown place', { code: 'INVALID_FIELD', in: 'cookie', path: [] }],
  ])('rejects %s', (_case, detail) => {
    expect(voteRejectedSchema.safeParse(rejected([detail])).success).toBe(false);
  });

  it('answers a closed event with VOTING_CLOSED', () => {
    const body = { error: { code: 'VOTING_CLOSED', message: 'Voting is closed', details: [] } };
    expect(votingClosedSchema.parse(body)).toEqual(body);
  });

  it('answers a vote made for options replaced since with OPTIONS_CHANGED, as a conflict', () => {
    const conflict = (code: string) => ({ error: { code, message: 'No', details: [] } });
    expect(optionsChangedSchema.parse(conflict('OPTIONS_CHANGED'))).toEqual(
      conflict('OPTIONS_CHANGED'),
    );
    expect(voteConflictSchema.safeParse(conflict('OPTIONS_CHANGED')).success).toBe(true);
    expect(voteConflictSchema.safeParse(conflict('VOTING_CLOSED')).success).toBe(true);
    expect(voteConflictSchema.safeParse(conflict('ALREADY_CONFIRMED')).success).toBe(false);
    expect(castVoteEndpoint.responses[409].schema).toBe(castConflictSchema);
  });
});

describe('cast vote endpoint', () => {
  it('creates a participation under the participation link', () => {
    expect(castVoteEndpoint).toMatchObject({
      method: 'post',
      path: '/api/public/events/{id}/participations',
      headers: castVoteHeadersSchema,
      body: castVoteBodySchema,
    });
    expect(Object.keys(castVoteEndpoint.responses)).toEqual([
      '201',
      '400',
      '403',
      '404',
      '409',
      '410',
      '429',
      '500',
    ]);
  });

  it('answers the participation ID, not the token the voter holds, and whether it was stored before', () => {
    const created = castVoteEndpoint.responses[201].schema;
    const cast = { participationId: july6 };
    expect(created.parse(cast)).toEqual(cast);
    expect(created.safeParse({ ...cast, participationId: 'p-1' }).success).toBe(false);
    expect(created.parse({ ...cast, repeated: true })).toEqual({ ...cast, repeated: true });
  });
});

const refusal = (code: string) => ({ error: { code, message: 'No', details: [] } });

describe('a vote of an event that has a list of who votes', () => {
  it('is refused with a code of its own when the token is of nobody on it', () => {
    const body = refusal('NOT_ON_THE_LIST');
    expect(notOnTheListSchema.parse(body)).toEqual(body);
    expect(castForbiddenSchema.parse(body)).toEqual(body);
    expect(castVoteEndpoint.responses[403].schema).toBe(castForbiddenSchema);
  });
});

describe('a vote of an event that asks for the email', () => {
  it('is refused until the token has confirmed one', () => {
    const body = refusal('EMAIL_NOT_CONFIRMED');
    expect(emailNotConfirmedSchema.parse(body)).toEqual(body);
    expect(castForbiddenSchema.parse(body)).toEqual(body);
  });

  it('is refused when the email has voted, a conflict of casting only', () => {
    const body = refusal('ALREADY_VOTED');
    expect(alreadyVotedSchema.parse(body)).toEqual(body);
    expect(castConflictSchema.parse(body)).toEqual(body);
    expect(voteConflictSchema.safeParse(body).success).toBe(false);
  });

  it.each(['VOTING_CLOSED', 'OPTIONS_CHANGED'])('keeps the conflict %s', (code) => {
    expect(castConflictSchema.parse(refusal(code))).toEqual(refusal(code));
  });
});
