import { describe, expect, it } from 'vitest';
import {
  deleteVoterListEndpoint,
  listOfAnotherAccountSchema,
  saveVoterListEndpoint,
  voterListBodySchema,
  voterListConflictSchema,
  voterListDeletedSchema,
  voterListRejectedSchema,
  voterListSchema,
  voterListsEndpoint,
  voterListsSchema,
} from './voter-lists.js';

const family = {
  id: '5b0f3c1e-8f0a-4c57-9d7e-2f6f3f5f1a11',
  name: 'Familia',
  people: [{ name: 'Ana' }, { name: 'Hugo' }],
  version: 'v1',
};
const body = { name: family.name, people: family.people };

const refusal = (code: string, details: object[] = []) => ({
  error: { code, message: 'The list was not saved', details },
});

describe('the lists of who votes that an account keeps', () => {
  it('come each with its name and its people', () => {
    const padel = { ...family, id: '7c1d5a0e-3b1f-4d8a-8a55-0d8f2f2b7c22', name: 'Pádel' };

    expect(voterListsSchema.parse([family, padel])).toEqual([family, padel]);
  });

  it('may be none', () => {
    expect(voterListsSchema.parse([])).toEqual([]);
  });

  it.each([
    ['an ID that is not one', { ...family, id: '1' }],
    ['no name', { ...family, name: '' }],
    ['no version', { ...family, version: '' }],
    ['nobody in it', { ...family, people: [] }],
    ['a person without a name', { ...family, people: [{ name: '' }] }],
    ['a person that is only a text', { ...family, people: ['Ana'] }],
  ])('are refused with %s', (_case, list) => {
    expect(voterListSchema.safeParse(list).success).toBe(false);
  });

  it('carry nothing that is not part of the contract', () => {
    const leaked = { ...family, ownerId: 'ana', people: [{ name: 'Ana', id: 'p1' }] };

    expect(voterListSchema.parse(leaked)).toEqual({ ...family, people: [{ name: 'Ana' }] });
  });

  it('are read with the session alone', () => {
    expect(voterListsEndpoint.method).toBe('get');
    expect(voterListsEndpoint.path).toBe('/api/me/voter-lists');
    expect(voterListsEndpoint.responses[200].schema).toBe(voterListsSchema);
    expect(Object.keys(voterListsEndpoint.responses)).toEqual(['200', '401', '500']);
  });
});

describe('saving a list', () => {
  it('sends it whole to the ID the page gave it, and answers it as it is kept', () => {
    expect(saveVoterListEndpoint.method).toBe('put');
    expect(saveVoterListEndpoint.path).toBe('/api/me/voter-lists/{id}');
    expect(saveVoterListEndpoint.params.parse({ id: family.id })).toEqual({ id: family.id });
    expect(saveVoterListEndpoint.body).toBe(voterListBodySchema);
    expect(saveVoterListEndpoint.responses[200].schema).toBe(voterListSchema);
    expect(Object.keys(saveVoterListEndpoint.responses)).toEqual([
      '200',
      '400',
      '401',
      '403',
      '409',
      '500',
    ]);
  });

  it('refuses an ID that is not one', () => {
    expect(saveVoterListEndpoint.params.safeParse({ id: 'familia' }).success).toBe(false);
  });

  it('takes the names as typed, for their rules to be checked by the API', () => {
    const typed = { name: '  ', people: [{ name: ' A ' }, { name: '' }] };

    expect(voterListBodySchema.parse(typed)).toEqual(typed);
    expect(voterListBodySchema.parse({ ...body, people: [] })).toEqual({ ...body, people: [] });
  });

  it('says the version of the list it changes, and none for a new one', () => {
    expect(voterListBodySchema.parse({ ...body, version: 'v1' })).toEqual({
      ...body,
      version: 'v1',
    });
    expect(voterListBodySchema.parse(body)).toEqual(body);
  });

  it.each([
    ['an empty version', { ...body, version: '' }],
    ['no name', { people: body.people }],
    ['no people', { name: body.name }],
    ['a name that is not text', { ...body, name: 7 }],
    ['a person that is only a text', { ...body, people: ['Ana'] }],
    ['a person whose name is not text', { ...body, people: [{ name: null }] }],
    ['a field that is not part of the contract', { ...body, id: family.id }],
    ['a person with one', { ...body, people: [{ name: 'Ana', phone: '600' }] }],
  ])('refuses a body with %s', (_case, sent) => {
    expect(voterListBodySchema.safeParse(sent).success).toBe(false);
  });

  it.each([
    { code: 'LIST_NAME_MISSING' },
    { code: 'LIST_NAME_TOO_LONG' },
    { code: 'NO_PEOPLE' },
    { code: 'TOO_MANY_PEOPLE' },
    { code: 'NAME_TOO_SHORT', index: 0 },
    { code: 'NAME_TOO_LONG', index: 12 },
    { code: 'INVALID_FIELD', in: 'body', path: ['people', 0, 'name'] },
  ])('says what the list breaks: $code', (problem) => {
    const refused = refusal('VALIDATION_FAILED', [problem]);

    expect(voterListRejectedSchema.parse(refused)).toEqual(refused);
  });

  it.each([
    ['a name whose place is not told', { code: 'NAME_TOO_SHORT' }],
    ['a place before the first', { code: 'NAME_TOO_SHORT', index: -1 }],
    ['a place between two', { code: 'NAME_TOO_LONG', index: 0.5 }],
    ['a problem no list has', { code: 'NAME_MISSING', index: 0 }],
  ])('does not say %s', (_case, problem) => {
    const refused = refusal('VALIDATION_FAILED', [problem]);

    expect(voterListRejectedSchema.safeParse(refused).success).toBe(false);
  });

  it.each(['TOO_MANY_LISTS', 'LIST_OF_ANOTHER_ACCOUNT', 'LIST_CHANGED'])(
    'says why a list that is right cannot be kept: %s',
    (code) => {
      expect(voterListConflictSchema.parse(refusal(code))).toEqual(refusal(code));
      expect(saveVoterListEndpoint.responses[409].schema).toBe(voterListConflictSchema);
    },
  );

  it('says no other reason', () => {
    expect(voterListConflictSchema.safeParse(refusal('NOT_FOUND')).success).toBe(false);
  });
});

describe('deleting a list', () => {
  it('names it in the path, and answers that the account does not have it', () => {
    expect(deleteVoterListEndpoint.method).toBe('delete');
    expect(deleteVoterListEndpoint.path).toBe('/api/me/voter-lists/{id}');
    expect(deleteVoterListEndpoint.params.parse({ id: family.id })).toEqual({ id: family.id });
    expect(deleteVoterListEndpoint.responses[200].schema).toBe(voterListDeletedSchema);
    expect(voterListDeletedSchema.parse({ deleted: true })).toEqual({ deleted: true });
    expect(voterListDeletedSchema.safeParse({ deleted: false }).success).toBe(false);
    expect(Object.keys(deleteVoterListEndpoint.responses)).toEqual([
      '200',
      '400',
      '401',
      '403',
      '409',
      '500',
    ]);
  });

  it('says when the list is another account’s, and gives no other reason', () => {
    const refused = refusal('LIST_OF_ANOTHER_ACCOUNT');

    expect(listOfAnotherAccountSchema.parse(refused)).toEqual(refused);
    expect(listOfAnotherAccountSchema.safeParse(refusal('LIST_CHANGED')).success).toBe(false);
    expect(deleteVoterListEndpoint.responses[409].schema).toBe(listOfAnotherAccountSchema);
  });
});
