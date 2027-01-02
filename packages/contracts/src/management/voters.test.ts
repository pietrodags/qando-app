import { describe, expect, it } from 'vitest';
import { eventCancelledSchema } from '../public-events/public-event.js';
import { managedEventEndpoint, managedEventSchema } from './managed-event.js';
import {
  changeVotersBodySchema,
  changeVotersEndpoint,
  chooseVotersBodySchema,
  chooseVotersEndpoint,
  markLinkSentEndpoint,
  votersChoiceConflictSchema,
  votersConflictSchema,
  votersRejectedSchema,
} from './voters.js';

const family = '3f0c8c1e-7c0f-4a57-8f3a-0d9a7f5b1e01';
const ana = '9b1f6d2a-5e43-4c1b-a7d8-2f6c3e4b5a02';
const hugo = 'c2a7e9d4-1b6f-4d38-9e05-7a8b9c0d1e03';

const conflict = (code: string) => ({ error: { code, message: 'No', details: [] } });

describe('choosing who votes', () => {
  it('takes a saved list, or nobody’s, and the people it replaces', () => {
    for (const body of [
      { listId: family, replacesVoterIds: [] },
      { listId: null, replacesVoterIds: [ana, hugo] },
    ]) {
      expect(chooseVotersBodySchema.parse(body)).toEqual(body);
    }
  });

  it('reads the IDs in lower case, as they are stored', () => {
    const body = { listId: family.toUpperCase(), replacesVoterIds: [ana.toUpperCase()] };
    expect(chooseVotersBodySchema.parse(body)).toEqual({ listId: family, replacesVoterIds: [ana] });
  });

  it.each([
    ['no list', { replacesVoterIds: [] }],
    ['no word of the people replaced', { listId: family }],
    ['a list that is no UUID', { listId: 'Familia', replacesVoterIds: [] }],
    ['a person replaced that is no UUID', { listId: family, replacesVoterIds: ['Ana'] }],
    ['names', { listId: family, replacesVoterIds: [], people: [{ name: 'Ana' }] }],
  ])('rejects a body with %s', (_case, body) => {
    expect(chooseVotersBodySchema.safeParse(body).success).toBe(false);
  });

  it('tells apart why nothing changed', () => {
    for (const code of [
      'LIST_NOT_FOUND',
      'LIST_NOT_ALLOWED',
      'ALREADY_CONFIRMED',
      'VOTING_CLOSED',
      'VOTES_EXIST',
      'VOTERS_CHANGED',
    ]) {
      expect(votersChoiceConflictSchema.safeParse(conflict(code)).success, code).toBe(true);
    }
    expect(votersChoiceConflictSchema.safeParse(conflict('VOTER_HAS_VOTED')).success).toBe(false);
  });

  it('is served by PUT /api/events/{id}/voters, answering the event', () => {
    expect(chooseVotersEndpoint.method).toBe('put');
    expect(chooseVotersEndpoint.path).toBe('/api/events/{id}/voters');
    expect(chooseVotersEndpoint.body).toBe(chooseVotersBodySchema);
    expect(chooseVotersEndpoint.responses[200].schema).toBe(managedEventSchema);
    expect(chooseVotersEndpoint.responses[409].schema).toBe(votersChoiceConflictSchema);
    expect(chooseVotersEndpoint.responses[410].schema).toBe(eventCancelledSchema);
  });
});

describe('adding and taking out voters', () => {
  it('takes who joins and who leaves, and the list they are seen on', () => {
    const body = { listId: family, add: [{ name: 'Eva' }], remove: [hugo] };
    expect(changeVotersBodySchema.parse(body)).toEqual(body);
    expect(changeVotersBodySchema.parse({ listId: family, add: [], remove: [] })).toEqual({
      listId: family,
      add: [],
      remove: [],
    });
  });

  it('reads the IDs in lower case, as they are stored', () => {
    const body = { listId: family.toUpperCase(), add: [], remove: [hugo.toUpperCase()] };
    expect(changeVotersBodySchema.parse(body)).toEqual({ listId: family, add: [], remove: [hugo] });
  });

  it.each([
    ['no list', { add: [], remove: [] }],
    ['no list at all', { listId: null, add: [], remove: [] }],
    ['no word of who joins', { listId: family, remove: [hugo] }],
    ['no word of who leaves', { listId: family, add: [{ name: 'Eva' }] }],
    ['a name alone', { listId: family, add: ['Eva'], remove: [] }],
    [
      'a person with more than a name',
      { listId: family, add: [{ name: 'Eva', id: ana }], remove: [] },
    ],
    ['somebody leaving by name', { listId: family, add: [], remove: ['Hugo'] }],
  ])('rejects a body with %s', (_case, body) => {
    expect(changeVotersBodySchema.safeParse(body).success).toBe(false);
  });

  it('refuses a list with nobody or too many, each name that no voter can have, or a broken request', () => {
    const rejected = (detail: object) => ({
      error: { code: 'VALIDATION_FAILED', message: 'No', details: [detail] },
    });
    for (const detail of [
      { code: 'NO_PEOPLE' },
      { code: 'TOO_MANY_PEOPLE' },
      { code: 'NAME_TOO_SHORT', index: 0 },
      { code: 'NAME_TOO_LONG', index: 2 },
      { code: 'INVALID_FIELD', in: 'body', path: ['add', 0, 'name'] },
    ]) {
      expect(votersRejectedSchema.safeParse(rejected(detail)).success, detail.code).toBe(true);
    }
    for (const detail of [{ code: 'NAME_TOO_SHORT' }, { code: 'LIST_NAME_MISSING' }]) {
      expect(votersRejectedSchema.safeParse(rejected(detail)).success, detail.code).toBe(false);
    }
  });

  it('tells apart why nothing changed', () => {
    for (const code of [
      'ALREADY_CONFIRMED',
      'VOTING_CLOSED',
      'VOTERS_CHANGED',
      'VOTER_HAS_VOTED',
    ]) {
      expect(votersConflictSchema.safeParse(conflict(code)).success, code).toBe(true);
    }
    expect(votersConflictSchema.safeParse(conflict('VOTES_EXIST')).success).toBe(false);
  });

  it('is served by PATCH /api/events/{id}/voters, answering the event', () => {
    expect(changeVotersEndpoint.method).toBe('patch');
    expect(changeVotersEndpoint.path).toBe('/api/events/{id}/voters');
    expect(changeVotersEndpoint.body).toBe(changeVotersBodySchema);
    expect(changeVotersEndpoint.responses[200].schema).toBe(managedEventSchema);
    expect(changeVotersEndpoint.responses[400].schema).toBe(votersRejectedSchema);
    expect(changeVotersEndpoint.responses[409].schema).toBe(votersConflictSchema);
  });
});

describe('marking a link as sent', () => {
  it('is served by PUT /api/events/{id}/voters/{voterId}/link-sent, answering the event', () => {
    expect(markLinkSentEndpoint.method).toBe('put');
    expect(markLinkSentEndpoint.path).toBe('/api/events/{id}/voters/{voterId}/link-sent');
    expect(markLinkSentEndpoint.responses[200].schema).toBe(managedEventSchema);
    expect(Object.keys(markLinkSentEndpoint.responses)).toEqual(
      Object.keys(managedEventEndpoint.responses),
    );
  });

  it('takes the event of the link and a person by their ID', () => {
    const params = { id: 'k3Jd9', voterId: ana };
    expect(markLinkSentEndpoint.params?.parse({ ...params, voterId: ana.toUpperCase() })).toEqual(
      params,
    );
    expect(markLinkSentEndpoint.params?.safeParse({ ...params, voterId: 'Ana' }).success).toBe(
      false,
    );
  });
});
