import * as z from 'zod';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  internalErrorSchema,
  rateLimitedResponse,
} from '../error.js';
import { eventCancelledSchema, eventNotFoundSchema, optionsChangedSchema } from './public-event.js';

/**
 * The capability to read and edit one vote. The voting page creates it (at least 128 random
 * bits, base64url without padding) before the first send, so a repeated send carries the same
 * token and a lost answer never costs the voter the link.
 */
export const voteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);

export const castVoteHeadersSchema = z.object({
  'x-vote-token': voteTokenSchema.meta({
    description:
      'The new vote-edit token. Sending it again stores no second vote: the first one stays as it was (`repeated`).',
  }),
});

export const voteStateSchema = z.enum(['available', 'preferred', 'unavailable']);

export const castVoteBodySchema = z
  .strictObject({
    name: z.string().optional().meta({
      description: 'Required on named events (2–30 characters trimmed), absent on anonymous ones.',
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
      description: 'The event asks for an email, and the token has confirmed none',
      schema: emailNotConfirmedSchema,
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
