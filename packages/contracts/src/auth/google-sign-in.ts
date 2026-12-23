import * as z from 'zod';
import { defineEndpoint } from '../endpoint.js';
import {
  foreignPageResponse,
  internalErrorSchema,
  rateLimitedResponse,
  validationFailedSchema,
} from '../error.js';
import { ownPathSchema } from './own-path.js';

/**
 * The fragment of the page's address when a sign-in with Google comes back failed. Never in the
 * query, where it would break the signature of a request to connect.
 */
export const googleSignInFailed = 'google-sign-in-failed';

export const googleSignInBodySchema = z
  .strictObject({
    from: ownPathSchema.meta({
      description: `The page the sign-in starts from, with its query. The browser comes back to it when the person gives up at Google, as it was, and when the sign-in fails, with the fragment \`#${googleSignInFailed}\`.`,
    }),
    returnTo: ownPathSchema.meta({ description: 'The page to go on at once signed in.' }),
    connectionRequest: z.string().min(1).optional().meta({
      description:
        'As in `SignInRequest`: with it the browser goes on with the request to connect, and not at `returnTo`.',
    }),
  })
  .meta({
    id: 'GoogleSignInRequest',
    description: 'Where a sign-in with Google comes back to.',
  });

export type GoogleSignInBody = z.input<typeof googleSignInBodySchema>;

export const googleSignInStartedSchema = z
  .object({
    continueTo: z.url().meta({
      description:
        'The address at Google that the browser opens next, with a whole navigation, within 5 minutes.',
    }),
  })
  .meta({
    id: 'GoogleSignInStarted',
    description:
      'A sign-in with Google is under way in this browser, the only one that can end it: a new one replaces it.',
  });

export type GoogleSignInStarted = z.infer<typeof googleSignInStartedSchema>;

export const googleSignInEndpoint = defineEndpoint({
  method: 'post',
  path: '/api/auth/google',
  summary:
    'Starts a sign-in with Google: Google sends the browser back signed in as the account of its verified email, created if the email has none',
  tags: ['auth'],
  body: googleSignInBodySchema,
  responses: {
    200: { description: 'The browser can go to Google', schema: googleSignInStartedSchema },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    403: foreignPageResponse,
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
