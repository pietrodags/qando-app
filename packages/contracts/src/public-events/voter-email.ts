import * as z from 'zod';
import {
  codeEmailSchema,
  codeExpiredSchema,
  codeNotDeliveredSchema,
  emailCodeSchema,
  signInCodeSentSchema,
  tooManyAttemptsSchema,
  wrongCodeSchema,
} from '../auth/sign-in.js';
import { voteTokenSchema } from '../capability-tokens.js';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  foreignPageResponse,
  internalErrorSchema,
  rateLimitedResponse,
  unauthenticatedSchema,
  validationFailedSchema,
} from '../error.js';
import { castVoteEndpoint, votingClosedSchema } from './cast-vote.js';
import { myVoteSchema } from './my-vote.js';
import { eventCancelledSchema, eventNotFoundSchema } from './public-event.js';

const notAsked = {
  description: 'No event that asks its voters for an email has this participation link',
  schema: eventNotFoundSchema,
};

export const voterCodeBodySchema = z
  .strictObject({ email: codeEmailSchema })
  .meta({ id: 'VoterCodeRequest', description: 'The email the voter gives, to send a code to.' });

export const sendVoterCodeEndpoint = defineEndpoint({
  method: 'post',
  path: '/api/public/events/{id}/voter-code',
  summary:
    'Sends a code to a voter’s email, replacing the last one for this event; it opens no session',
  tags: ['voting'],
  params: castVoteEndpoint.params,
  body: voterCodeBodySchema,
  responses: {
    200: { description: 'The code was delivered', schema: signInCodeSentSchema },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    403: foreignPageResponse,
    404: notAsked,
    409: { description: 'Voting is closed; no code was sent', schema: votingClosedSchema },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
    502: { description: 'The code email could not be delivered', schema: codeNotDeliveredSchema },
  },
});

export const confirmEmailBodySchema = z
  .strictObject({
    email: codeEmailSchema,
    code: emailCodeSchema.optional().meta({
      description: 'Left out by whoever is signed in with this email: the session confirms it.',
    }),
  })
  .meta({ id: 'ConfirmEmail', description: 'The voter’s email and the code sent to it.' });

export const emailConfirmedSchema = z
  .object({
    vote: myVoteSchema.nullable().meta({
      description:
        'The vote the email has in the event, from whichever device: the token now reads and edits it. Null when it has not voted.',
    }),
  })
  .meta({ id: 'EmailConfirmed', description: 'The token may cast or edit the vote of the email.' });

export type EmailConfirmed = z.infer<typeof emailConfirmedSchema>;

const confirmationRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(
    z.discriminatedUnion('code', [
      fieldProblemSchema,
      z.object({ code: z.literal('VOTE_TOKEN_TAKEN') }),
    ]),
  ),
}).meta({
  id: 'ConfirmationRejected',
  description:
    'The request breaks the contract, or the token has confirmed another email or is used in another event: it takes a new token, and no code is spent.',
});

export const emailRefusedSchema = z.union([
  confirmationRejectedSchema,
  wrongCodeSchema,
  codeExpiredSchema,
  tooManyAttemptsSchema,
]);

export const confirmEmailEndpoint = defineEndpoint({
  method: 'post',
  path: '/api/public/events/{id}/voter-email',
  summary:
    'Confirms a voter’s email for a vote token, with the code sent to it or the session of its account',
  tags: ['voting'],
  params: castVoteEndpoint.params,
  headers: z.object({
    'x-vote-token': voteTokenSchema.meta({
      description:
        'The vote-edit token the voting page created. Sending it again with the same email gets the same answer, whatever the code, unless it has voted in another event since.',
    }),
  }),
  body: confirmEmailBodySchema,
  responses: {
    200: { description: 'The email is confirmed', schema: emailConfirmedSchema },
    400: {
      description: 'Not confirmed: the code is wrong, expired or void, or the request is rejected',
      schema: emailRefusedSchema,
    },
    401: {
      description: 'No code, and no session of an account with this email',
      schema: unauthenticatedSchema,
    },
    403: foreignPageResponse,
    404: notAsked,
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});

export const accountVoteSchema = z
  .object({
    email: z.string().meta({
      description:
        'The account’s: a page that shows another one was opened before somebody else signed in.',
    }),
    vote: myVoteSchema.nullable().meta({
      description:
        'The vote of its email in the event, from whichever device. Null when it has not voted.',
    }),
  })
  .meta({ id: 'AccountVote', description: 'The vote of the account signed in.' });

export type AccountVote = z.infer<typeof accountVoteSchema>;

export const accountVoteEndpoint = defineEndpoint({
  method: 'get',
  path: '/api/public/events/{id}/account-vote',
  summary:
    'Reads the vote of the account signed in, in an event that asks its voters for an email; it confirms no email',
  tags: ['voting'],
  params: castVoteEndpoint.params,
  responses: {
    200: { description: 'The account and its vote', schema: accountVoteSchema },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    401: { description: 'No session', schema: unauthenticatedSchema },
    404: notAsked,
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
