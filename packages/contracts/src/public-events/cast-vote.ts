import * as z from 'zod';
import { voteTokenSchema } from '../capability-tokens.js';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  internalErrorSchema,
  rateLimitedResponse,
} from '../error.js';
import { eventCancelledSchema, eventNotFoundSchema, optionsChangedSchema } from './public-event.js';

export const castVoteHeadersSchema = z.object({
  'x-vote-token': voteTokenSchema.meta({
    description:
      'The new vote-edit token or, in an event with a list of who votes, the token of a person’s own link. Sending it again stores no second vote: the first one stays as it was (`repeated`).',
  }),
});

export const voteStateSchema = z.enum(['available', 'preferred', 'unavailable']);

export const castVoteBodySchema = z
  .strictObject({
    name: z.string().optional().meta({
      description:
        'Required on named events (2–30 characters trimmed), absent on anonymous ones. A person votes under their name on the event’s list, whatever this says.',
    }),
    votes: z
      .record(z.string(), voteStateSchema)
      .meta({ description: 'One state per option ID: every option of the event exactly once.' }),
  })
  .meta({ id: 'CastVote', description: 'A participant’s answer to every option of the event.' });

export type CastVoteBody = z.infer<typeof castVoteBodySchema>;

export const voteCastSchema = z
  .object({
    participationId: z.uuid(),
    repeated: z.literal(true).optional().meta({
      description:
        'Only when a send with this token had stored the vote before: it stays as it was, and an edit replaces it.',
    }),
  })
  .meta({ id: 'VoteCast', description: 'The vote stored with this token.' });

export type VoteCast = z.infer<typeof voteCastSchema>;

/** An option that is not the event's is no problem of the vote: a conflict (`OPTIONS_CHANGED`). */
export const voteRuleProblemSchemas = [
  fieldProblemSchema,
  z.object({ code: z.literal('NAME_TOO_SHORT') }),
  z.object({ code: z.literal('NAME_TOO_LONG') }),
  z.object({ code: z.literal('NAME_NOT_ALLOWED') }),
  z.object({ code: z.literal('OPTION_MISSING'), optionId: z.string() }),
  z.object({ code: z.literal('SEVERAL_PREFERRED'), optionIds: z.array(z.string()).readonly() }),
] as const;

export const voteProblemSchema = z
  .discriminatedUnion('code', [
    ...voteRuleProblemSchemas,
    z.object({ code: z.literal('VOTE_TOKEN_TAKEN') }),
  ])
  .meta({ id: 'VoteProblem' });

export type VoteProblemDetail = z.infer<typeof voteProblemSchema>;

export const voteRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(voteProblemSchema),
}).meta({
  id: 'VoteRejected',
  description:
    'Nothing was stored: the request breaks the contract, the vote breaks a rule of the event, or the token already belongs to a vote of another event.',
});

export const votingClosedSchema = errorBodySchema('VOTING_CLOSED', {}).meta({
  id: 'VotingClosed',
  description: 'The deadline has passed, the organizer closed voting or confirmed a date.',
});

export const voteConflictSchema = z.union([votingClosedSchema, optionsChangedSchema]).meta({
  id: 'VoteConflict',
  description:
    'Nothing was stored: voting is closed (`VOTING_CLOSED`), or the vote answers an option the event no longer has (`OPTIONS_CHANGED`), checked before its rules.',
});

export const alreadyVotedSchema = errorBodySchema('ALREADY_VOTED', {}).meta({
  id: 'AlreadyVoted',
  description:
    'The email has a vote in the event, cast with another token. This token reads and edits it.',
});

export const castConflictSchema = z
  .union([votingClosedSchema, optionsChangedSchema, alreadyVotedSchema])
  .meta({
    id: 'CastConflict',
    description:
      'Nothing was stored: a conflict of any vote, or the token’s email has voted already (`ALREADY_VOTED`).',
  });

export const emailNotConfirmedSchema = errorBodySchema('EMAIL_NOT_CONFIRMED', {}).meta({
  id: 'EmailNotConfirmed',
  description: 'The event asks for an email, and the token has confirmed none.',
});

export const notOnTheListSchema = errorBodySchema('NOT_ON_THE_LIST', {}).meta({
  id: 'NotOnTheList',
  description: 'The event has a list of who votes, and the token is of nobody on it.',
});

export const castForbiddenSchema = z.union([emailNotConfirmedSchema, notOnTheListSchema]).meta({
  id: 'CastForbidden',
  description:
    'Nothing was stored: the token has not confirmed the email the event asks for (`EMAIL_NOT_CONFIRMED`), or is of nobody on its list of who votes (`NOT_ON_THE_LIST`).',
});

export const castVoteEndpoint = defineEndpoint({
  method: 'post',
  path: '/api/public/events/{id}/participations',
  summary: 'Casts a vote through the participation link',
  tags: ['voting'],
  params: z.object({
    id: z.string().min(1).meta({ description: 'The participation ID of the link.' }),
  }),
  headers: castVoteHeadersSchema,
  body: castVoteBodySchema,
  responses: {
    201: {
      description: 'The vote is stored (or was, by a send with this token)',
      schema: voteCastSchema,
    },
    400: { description: 'The vote was rejected; nothing was stored', schema: voteRejectedSchema },
    403: {
      description: 'The token may not vote in this event',
      schema: castForbiddenSchema,
    },
    404: { description: 'No event has this participation link', schema: eventNotFoundSchema },
    409: {
      description:
        'Voting is closed, the options were replaced since the page loaded, or the email has voted',
      schema: castConflictSchema,
    },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
