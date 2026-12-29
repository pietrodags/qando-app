import { describe, expect, it } from 'vitest';
import { editVoteRejectedSchema } from '../public-events/my-vote.js';
import { eventCancelledSchema } from '../public-events/public-event.js';
import { managedEventSchema } from './managed-event.js';
import {
  organizerVoteBodySchema,
  organizerVoteConflictSchema,
  organizerVoteEndpoint,
} from './organizer-vote.js';

const july6 = '0b7c2f6e-3a52-4f43-9d1e-6f0e2b9a1c10';

describe('organizer vote contract', () => {
  it('takes one state for each option and no name, which is the account’s', () => {
    expect(organizerVoteBodySchema.parse({ votes: { [july6]: 'preferred' } })).toEqual({
      votes: { [july6]: 'preferred' },
    });
    expect(organizerVoteBodySchema.safeParse({ votes: { [july6]: 'maybe' } }).success).toBe(false);
    expect(organizerVoteBodySchema.safeParse({}).success).toBe(false);
    expect(
      organizerVoteBodySchema.safeParse({ name: 'Ana', votes: { [july6]: 'preferred' } }).success,
    ).toBe(false);
  });

  it('refuses a vote on a confirmed or closed event, or for options replaced', () => {
    const conflict = (code: string) => ({ error: { code, message: 'No', details: [] } });
    for (const code of ['ALREADY_CONFIRMED', 'VOTING_CLOSED', 'OPTIONS_CHANGED']) {
      expect(organizerVoteConflictSchema.safeParse(conflict(code)).success).toBe(true);
    }
    expect(organizerVoteConflictSchema.safeParse(conflict('VOTES_EXIST')).success).toBe(false);
  });

  it('is served by PUT /api/events/{id}/vote, answering the event', () => {
    expect(organizerVoteEndpoint.method).toBe('put');
    expect(organizerVoteEndpoint.path).toBe('/api/events/{id}/vote');
    expect(organizerVoteEndpoint.body).toBe(organizerVoteBodySchema);
    expect(organizerVoteEndpoint.responses[200].schema).toBe(managedEventSchema);
    expect(organizerVoteEndpoint.responses[400].schema).toBe(editVoteRejectedSchema);
    expect(organizerVoteEndpoint.responses[409].schema).toBe(organizerVoteConflictSchema);
    expect(organizerVoteEndpoint.responses[410].schema).toBe(eventCancelledSchema);
    expect(Object.keys(organizerVoteEndpoint.responses)).toEqual([
      '200',
      '400',
      '401',
      '403',
      '409',
      '410',
      '429',
      '500',
    ]);
  });

  it('reads the management token and the token of a vote the browser holds, both optional', () => {
    const both = { 'x-management-token': 'a'.repeat(22), 'x-vote-token': 'b'.repeat(22) };
    expect(organizerVoteEndpoint.params.parse({ id: 'k3Jd9' })).toEqual({ id: 'k3Jd9' });
    expect(organizerVoteEndpoint.headers.parse({ ...both, cookie: 'a=1' })).toEqual(both);
    expect(organizerVoteEndpoint.headers.parse({})).toEqual({});
    expect(organizerVoteEndpoint.headers.safeParse({ 'x-vote-token': 'short' }).success).toBe(
      false,
    );
  });
});
