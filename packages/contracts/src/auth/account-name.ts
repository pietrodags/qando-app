import * as z from 'zod';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  internalErrorSchema,
  unauthenticatedSchema,
} from '../error.js';
import { signedInAccountSchema } from './session.js';
import { crossSiteSessionSchema } from './sign-out.js';

const accountShownSchema = z.strictObject(signedInAccountSchema.shape).meta({
  id: 'AccountShown',
  description:
    'The account as the page shows it, for the name to change only while the session’s account has this email and this name.',
});

export const changeNameBodySchema = z
  .strictObject({
    name: z.string().meta({ description: '2–30 characters as people see them, once trimmed.' }),
    ifStill: accountShownSchema.optional(),
  })
  .meta({ id: 'ChangeName', description: 'The name the account takes.' });

export type ChangeNameBody = z.infer<typeof changeNameBodySchema>;

const nameProblemSchema = z
  .union([
    fieldProblemSchema,
    z.object({ code: z.enum(['NAME_MISSING', 'NAME_TOO_SHORT', 'NAME_TOO_LONG']) }),
  ])
  .meta({ id: 'NameProblem' });

export const nameRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(nameProblemSchema),
}).meta({
  id: 'NameRejected',
  description: 'The name was not changed: it breaks its rule, or the request the contract.',
});

export type NameRejectedBody = z.infer<typeof nameRejectedSchema>;

export const changeNameEndpoint = defineEndpoint({
  method: 'patch',
  path: '/api/me',
  summary:
    'Changes the name of the signed-in account, which is the organizer’s in all its events, those already created too',
  tags: ['auth'],
  body: changeNameBodySchema,
  responses: {
    200: {
      description:
        'The account as it is now: with its new name, or unchanged when it is not the one of `ifStill`',
      schema: signedInAccountSchema,
    },
    400: { description: 'The name was not changed', schema: nameRejectedSchema },
    401: { description: 'The request carries no session', schema: unauthenticatedSchema },
    403: {
      description: 'The session was sent from a page of another site, or without `Origin`',
      schema: crossSiteSessionSchema,
    },
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
