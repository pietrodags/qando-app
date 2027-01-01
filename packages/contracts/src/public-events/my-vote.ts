import * as z from 'zod';
import { voteTokenSchema } from '../capability-tokens.js';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  internalErrorSchema,
  rateLimitedResponse,
  validationFailedSchema,
} from '../error.js';
import {
  castVoteBodySchema,
  castVoteEndpoint,
  voteRuleProblemSchemas,
  voteStateSchema,
  voteConflictSchema,
} from './cast-vote.js';
import { eventCancelledSchema, eventNotFoundSchema } from './public-event.js';

export const myVoteHeadersSchema = z.object({
  'x-vote-token': voteTokenSchema.meta({
    description:
      'The vote-edit token the voting page created, which holds the vote cast with it or, in an event that asks for the email, the vote of the email it confirmed; or the token of a person’s own link, in an event with a list of who votes.',
  }),
});

export const myVoteSchema = z
  .object({
    name: z
      .string()
      .optional()
      .meta({ description: 'The trimmed name; absent on anonymous events.' }),
    votes: z
      .record(z.string(), voteStateSchema)
      .meta({ description: 'One state per option ID of the event.' }),
    byOrganizer: z.literal(true).optional().meta({
      description:
        'It is the organizer’s own vote, which their session opens too, also one they cast with their email’s code; absent on any other. An edit does not send it.',
    }),
  })
  .meta({ id: 'MyVote', description: 'The vote a vote-edit token holds.' });

export type MyVote = z.infer<typeof myVoteSchema>;

export const listedVoterSchema = z.object({ name: z.string(), votes: z.null() }).meta({
  id: 'ListedVoter',
  description: 'A person on the event’s list of who votes, who has not voted.',
});

export type ListedVoter = z.infer<typeof listedVoterSchema>;

export const voteForbiddenSchema = errorBodySchema('FORBIDDEN', {}).meta({
  id: 'Forbidden',
  description:
    'The token holds no vote of this event: none at all, one of another event, or its email has not voted. An edit is refused too to a person on the event’s list who has not voted.',
});

export const editVoteProblemSchema = z
  .discriminatedUnion('code', [...voteRuleProblemSchemas])
  .meta({ id: 'EditVoteProblem' });

export type EditVoteProblemDetail = z.infer<typeof editVoteProblemSchema>;

export const editVoteRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(editVoteProblemSchema),
}).meta({
  id: 'EditVoteRejected',
  description:
    'Nothing was changed: the request breaks the contract or the vote breaks a rule of the event.',
});

const path = '/api/public/events/{id}/participations/mine';

export const myVoteEndpoint = defineEndpoint({
  method: 'get',
  path,
  summary: 'Reads the vote of a vote-edit token, or whose own link it is',
  tags: ['voting'],
  params: castVoteEndpoint.params,
  headers: myVoteHeadersSchema,
  responses: {
    200: {
      description:
        'The stored vote, or the person on the event’s list who has not voted, whatever the event’s state',
      schema: z.union([myVoteSchema, listedVoterSchema]),
    },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    403: {
      description: 'The token holds no vote of this event, and is of nobody on its list',
      schema: voteForbiddenSchema,
    },
    404: { description: 'No event has this participation link', schema: eventNotFoundSchema },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});

export const editVoteEndpoint = defineEndpoint({
  method: 'put',
  path,
  summary: 'Replaces the vote of a vote-edit token',
  tags: ['voting'],
  params: castVoteEndpoint.params,
  headers: myVoteHeadersSchema,
  body: castVoteBodySchema,
  responses: {
    200: {
      description: 'The vote is replaced; the answer is what was stored',
      schema: myVoteSchema,
    },
    400: { description: 'The edit was rejected; nothing changed', schema: editVoteRejectedSchema },
    403: { description: 'The token holds no vote of this event', schema: voteForbiddenSchema },
    404: { description: 'No event has this participation link', schema: eventNotFoundSchema },
    409: {
      description: 'Voting is closed, or the options were replaced since the page loaded',
      schema: voteConflictSchema,
    },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
