import * as z from 'zod';
import { voteTokenSchema } from '../capability-tokens.js';
import { defineEndpoint } from '../endpoint.js';
import { internalErrorSchema, rateLimitedResponse, unauthenticatedSchema } from '../error.js';
import { castVoteBodySchema, votingClosedSchema } from '../public-events/cast-vote.js';
import { editVoteRejectedSchema } from '../public-events/my-vote.js';
import { eventCancelledSchema, optionsChangedSchema } from '../public-events/public-event.js';
import { alreadyConfirmedSchema } from './confirm-option.js';
import {
  managedEventEndpoint,
  managedEventSchema,
  managementForbiddenSchema,
  managementHeadersSchema,
} from './managed-event.js';

export const organizerVoteBodySchema = castVoteBodySchema.pick({ votes: true }).meta({
  id: 'OrganizerVote',
  description:
    'The organizer’s answer to every option of the event. Its name is the account’s; an anonymous event’s has none.',
});

export type OrganizerVoteBody = z.infer<typeof organizerVoteBodySchema>;

export const organizerVoteConflictSchema = z
  .union([alreadyConfirmedSchema, votingClosedSchema, optionsChangedSchema])
  .meta({
    id: 'OrganizerVoteConflict',
    description:
      'Nothing was stored, the first that applies: a date is confirmed (`ALREADY_CONFIRMED`), voting is closed (`VOTING_CLOSED`), or the vote answers an option the event no longer has (`OPTIONS_CHANGED`).',
  });

export const organizerVoteEndpoint = defineEndpoint({
  method: 'put',
  path: '/api/events/{id}/vote',
  summary:
    'Casts the organizer’s own vote or replaces it: one for each event, whatever it is sent from',
  tags: ['management'],
  params: managedEventEndpoint.params,
  headers: managementHeadersSchema.extend({
    'x-vote-token': voteTokenSchema.optional().meta({
      description:
        'The vote-edit token of a vote the organizer had cast through the participation link: it becomes the organizer’s instead of counting beside it. Only in a `named` event, under the organizer’s name and while they have no vote; ignored otherwise, as the vote may be somebody else’s.',
    }),
  }),
  body: organizerVoteBodySchema,
  responses: {
    200: {
      description: 'The vote is stored: the event as its organizer manages it',
      schema: managedEventSchema,
    },
    400: { description: 'The vote was rejected; nothing changed', schema: editVoteRejectedSchema },
    401: { description: 'The request carries no credential', schema: unauthenticatedSchema },
    403: {
      description: 'The credential does not manage this event',
      schema: managementForbiddenSchema,
    },
    409: {
      description: 'The event is confirmed or closed, or the options were replaced',
      schema: organizerVoteConflictSchema,
    },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
