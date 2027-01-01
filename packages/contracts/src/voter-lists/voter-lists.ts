import * as z from 'zod';
import { crossSiteSessionSchema } from '../auth/sign-out.js';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  internalErrorSchema,
  unauthenticatedSchema,
  validationFailedSchema,
} from '../error.js';

export const voterListSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    people: z
      .array(z.object({ name: z.string().min(1) }))
      .min(1)
      .meta({ description: 'In alphabetical order, nobody twice.' }),
  })
  .meta({
    id: 'VoterList',
    description:
      'People an organizer keeps together to say who votes in an event, in one event after another.',
  });

export type VoterList = z.infer<typeof voterListSchema>;

export const voterListsSchema = z.array(voterListSchema).meta({
  id: 'VoterLists',
  description: 'Every list the account keeps, in alphabetical order.',
});

export const voterListsEndpoint = defineEndpoint({
  method: 'get',
  path: '/api/me/voter-lists',
  summary: 'Lists the people the signed-in account keeps to say who votes, list by list',
  tags: ['voter-lists'],
  responses: {
    200: { description: 'The account’s lists, maybe none', schema: voterListsSchema },
    401: { description: 'The request carries no session', schema: unauthenticatedSchema },
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});

const voterListParamsSchema = z.strictObject({
  id: z.uuid().meta({
    description:
      'The list. The page makes the ID of a new one, and sends it again with the list when an answer is lost: it is kept once.',
  }),
});

export const voterListBodySchema = z
  .strictObject({
    name: z.string().meta({ description: '1–50 characters as people see them, once trimmed.' }),
    people: z
      .array(
        z.strictObject({
          name: z
            .string()
            .meta({ description: '2–30 characters as people see them, once trimmed.' }),
        }),
      )
      .meta({
        description:
          '1–300 people. A name written more than once, whatever its case and its spaces, is one person, kept as first written.',
      }),
  })
  .meta({ id: 'SaveVoterList', description: 'The whole list, in place of what it was.' });

export type VoterListBody = z.infer<typeof voterListBodySchema>;

const voterListProblemSchema = z
  .union([
    fieldProblemSchema,
    z.object({
      code: z.enum(['LIST_NAME_MISSING', 'LIST_NAME_TOO_LONG', 'NO_PEOPLE', 'TOO_MANY_PEOPLE']),
    }),
    z.object({
      code: z.enum(['NAME_TOO_SHORT', 'NAME_TOO_LONG']),
      index: z.int().min(0).meta({ description: 'The person’s place in `people`, from 0.' }),
    }),
  ])
  .meta({ id: 'VoterListProblem' });

export const voterListRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(voterListProblemSchema),
}).meta({
  id: 'VoterListRejected',
  description:
    'Nothing was saved: every rule the list breaks, or the parts of the request that break the contract.',
});

export type VoterListRejectedBody = z.infer<typeof voterListRejectedSchema>;

export const voterListConflictSchema = z
  .union([errorBodySchema('TOO_MANY_LISTS', {}), errorBodySchema('LIST_OF_ANOTHER_ACCOUNT', {})])
  .meta({
    id: 'VoterListConflict',
    description:
      'Nothing was saved: the account keeps 50 lists already and this is a new one (`TOO_MANY_LISTS`), or the list belongs to another account, as when the browser’s session is no longer the one the page read it with (`LIST_OF_ANOTHER_ACCOUNT`).',
  });

export type VoterListConflictBody = z.infer<typeof voterListConflictSchema>;

export const saveVoterListEndpoint = defineEndpoint({
  method: 'put',
  path: '/api/me/voter-lists/{id}',
  summary: 'Saves a list of the signed-in account, a new one or one it has',
  tags: ['voter-lists'],
  params: voterListParamsSchema,
  body: voterListBodySchema,
  responses: {
    200: { description: 'The list as it is kept', schema: voterListSchema },
    400: { description: 'The list was not saved', schema: voterListRejectedSchema },
    401: { description: 'The request carries no session', schema: unauthenticatedSchema },
    403: {
      description: 'The session was sent from a page of another site, or without `Origin`',
      schema: crossSiteSessionSchema,
    },
    409: {
      description: 'The account has too many lists, or the list is not its own',
      schema: voterListConflictSchema,
    },
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});

export const voterListDeletedSchema = z.object({ deleted: z.literal(true) }).meta({
  id: 'VoterListDeleted',
  description: 'The account has no such list: it is deleted, or there was none.',
});

export type VoterListDeleted = z.infer<typeof voterListDeletedSchema>;

export const deleteVoterListEndpoint = defineEndpoint({
  method: 'delete',
  path: '/api/me/voter-lists/{id}',
  summary: 'Deletes a list of the signed-in account',
  tags: ['voter-lists'],
  params: voterListParamsSchema,
  responses: {
    200: { description: 'The account has no such list now', schema: voterListDeletedSchema },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    401: { description: 'The request carries no session', schema: unauthenticatedSchema },
    403: {
      description: 'The session was sent from a page of another site, or without `Origin`',
      schema: crossSiteSessionSchema,
    },
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
