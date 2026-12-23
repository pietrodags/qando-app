import * as z from 'zod';
import { defineEndpoint } from '../endpoint.js';
import { internalErrorSchema, unauthenticatedSchema } from '../error.js';

export const organizerNameSchema = z
  .object({
    organizerName: z.string().nullable().meta({
      description:
        'The organizer name of the account’s most recently created event or, before its first, the name the account has, if any; otherwise `null`.',
    }),
  })
  .meta({
    id: 'OrganizerName',
    description: 'The name a new event of the signed-in account starts with, which it can change.',
  });

export type OrganizerName = z.infer<typeof organizerNameSchema>;

export const organizerNameEndpoint = defineEndpoint({
  method: 'get',
  path: '/api/me/organizer-name',
  summary:
    'Answers the organizer name a new event of the signed-in account proposes: its most recently created event’s or, before the first, the account’s own',
  tags: ['management'],
  responses: {
    200: {
      description: 'The name, or `null` when there is none to propose',
      schema: organizerNameSchema,
    },
    401: { description: 'The request carries no session', schema: unauthenticatedSchema },
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
