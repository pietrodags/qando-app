import * as z from 'zod';
import { defineEndpoint } from '../endpoint.js';
import { internalErrorSchema } from '../error.js';

export const signedInAccountSchema = z
  .object({
    name: z.string().meta({
      description: "Empty until a sign-in or the account's first event gives it one.",
    }),
    email: z.string(),
  })
  .meta({ id: 'SignedInAccount', description: 'The account the browser is signed in as.' });

export type SignedInAccount = z.infer<typeof signedInAccountSchema>;

/**
 * The cookie, readable by the pages, of a browser signed in: a hint for what cannot wait for
 * `sessionEndpoint`, whose answer is the truth. Its value is another one at each sign-in, and opens
 * nothing.
 */
export const signedInMark = 'qando.signed_in';

export const sessionEndpoint = defineEndpoint({
  method: 'get',
  path: '/api/auth/session',
  summary:
    'Tells a page whether its browser is signed in: the account of its session, or `null` without one (never `401`, as every page asks)',
  tags: ['auth'],
  responses: {
    200: {
      description: 'The account signed in, or `null`',
      schema: signedInAccountSchema.nullable(),
    },
    500: { description: 'The session could not be read', schema: internalErrorSchema },
  },
});
