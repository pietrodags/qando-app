import * as z from 'zod';
import { defineEndpoint } from '../endpoint.js';
import {
  errorBodySchema,
  fieldProblemSchema,
  internalErrorSchema,
  rateLimitedResponse,
  unauthenticatedSchema,
  validationFailedSchema,
} from '../error.js';
import { votingClosedSchema } from '../public-events/cast-vote.js';
import { eventCancelledSchema } from '../public-events/public-event.js';
import { listedPersonSchema, peopleProblemSchemas } from '../voter-lists/voter-lists.js';
import { alreadyConfirmedSchema } from './confirm-option.js';
import {
  managedEventEndpoint,
  managedEventSchema,
  managementForbiddenSchema,
} from './managed-event.js';
import { votesExistSchema } from './replace-options.js';

/** A UUID in either letter case, read in lower case as it is stored and answered. */
const idSchema = z.uuid().toLowerCase();

const votersChangedSchema = errorBodySchema('VOTERS_CHANGED', {}).meta({
  id: 'VotersChanged',
  description: 'Who votes in the event is no longer what the page shows: it reads the event again.',
});

export const chooseVotersBodySchema = z
  .strictObject({
    listId: idSchema.nullable().meta({
      description:
        'One of the lists that the session’s account keeps, whose people vote as it has them now. Null: anybody with the participation link votes.',
    }),
    replacesVoterIds: z.array(idSchema).meta({
      description:
        'The IDs of the people the page shows on the event’s list, none without one: unless they are the current ones, nothing changes (`VOTERS_CHANGED`), so a page opened earlier never undoes a list whose links are on their way.',
    }),
  })
  .meta({ id: 'ChooseVoters', description: 'Who votes in an event, in place of who did.' });

export type ChooseVotersBody = z.infer<typeof chooseVotersBodySchema>;

export const votersChoiceConflictSchema = z
  .union([
    errorBodySchema('LIST_NOT_FOUND', {}),
    errorBodySchema('LIST_NOT_ALLOWED', {}),
    alreadyConfirmedSchema,
    votingClosedSchema,
    votesExistSchema,
    votersChangedSchema,
  ])
  .meta({
    id: 'VotersChoiceConflict',
    description:
      'Nothing changed, the first that applies: the session’s account keeps no such list, as when another device deleted it or the browser has no session (`LIST_NOT_FOUND`); the event does not ask for the name alone (`LIST_NOT_ALLOWED`); a date is confirmed (`ALREADY_CONFIRMED`); voting is closed (`VOTING_CLOSED`); somebody other than the organizer has voted (`VOTES_EXIST`); the people are not the ones the request replaces (`VOTERS_CHANGED`).',
  });

export const chooseVotersEndpoint = defineEndpoint({
  method: 'put',
  path: '/api/events/{id}/voters',
  summary:
    'Says who votes in an event, a saved list or anybody, while voting is open and nobody but its organizer has voted',
  tags: ['management'],
  params: managedEventEndpoint.params,
  headers: managedEventEndpoint.headers,
  body: chooseVotersBodySchema,
  responses: {
    200: {
      description:
        'They are who votes, also when they already were: the event as its organizer manages it. Whoever was there under the same name keeps their link; those of the others stop working.',
      schema: managedEventSchema,
    },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    401: { description: 'The request carries no credential', schema: unauthenticatedSchema },
    403: {
      description: 'The credential does not manage this event',
      schema: managementForbiddenSchema,
    },
    409: {
      description: 'The list cannot be chosen, or who votes can no longer change',
      schema: votersChoiceConflictSchema,
    },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});

export const changeVotersBodySchema = z
  .strictObject({
    listId: idSchema.meta({
      description:
        'The `id` of the event’s list that the page shows: once another one is chosen, or none, nothing changes (`VOTERS_CHANGED`).',
    }),
    add: z.array(listedPersonSchema).meta({
      description:
        'Who joins. Whoever is there already, whatever the case and the spaces of the name, is not added again. They join the saved list too when it is one of the session’s account, while it has room.',
    }),
    remove: z.array(idSchema).meta({
      description:
        'The IDs of who leaves, whose links stop working. The saved list keeps them. One that is not there is left out.',
    }),
  })
  .meta({
    id: 'ChangeVoters',
    description: 'Who joins an event’s list and who leaves it; everybody else stays as they are.',
  });

export type ChangeVotersBody = z.infer<typeof changeVotersBodySchema>;

const votersProblemSchema = z
  .union([fieldProblemSchema, ...peopleProblemSchemas])
  .meta({ id: 'VotersProblem' });

export const votersRejectedSchema = errorBodySchema('VALIDATION_FAILED', {
  details: z.array(votersProblemSchema),
}).meta({
  id: 'VotersRejected',
  description:
    'Nothing changed: the list would have nobody or more than 300 people, a name is not valid, or the parts of the request that break the contract.',
});

export const votersConflictSchema = z
  .union([
    alreadyConfirmedSchema,
    votingClosedSchema,
    votersChangedSchema,
    errorBodySchema('VOTER_HAS_VOTED', {}),
  ])
  .meta({
    id: 'VotersConflict',
    description:
      'Nothing changed, the first that applies: a date is confirmed (`ALREADY_CONFIRMED`); voting is closed (`VOTING_CLOSED`); the event’s list is another one, or it has none (`VOTERS_CHANGED`); somebody who would leave has voted (`VOTER_HAS_VOTED`).',
  });

export const changeVotersEndpoint = defineEndpoint({
  method: 'patch',
  path: '/api/events/{id}/voters',
  summary: 'Adds people to an event’s list of who votes and takes others out, while voting is open',
  tags: ['management'],
  params: managedEventEndpoint.params,
  headers: managedEventEndpoint.headers,
  body: changeVotersBodySchema,
  responses: {
    200: {
      description: 'The list is changed: the event as its organizer manages it',
      schema: managedEventSchema,
    },
    400: { description: 'The list was not changed', schema: votersRejectedSchema },
    401: { description: 'The request carries no credential', schema: unauthenticatedSchema },
    403: {
      description: 'The credential does not manage this event',
      schema: managementForbiddenSchema,
    },
    409: {
      description:
        'The event is confirmed or closed, its list is another one, or somebody who would leave has voted',
      schema: votersConflictSchema,
    },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});

export const markLinkSentEndpoint = defineEndpoint({
  method: 'put',
  path: '/api/events/{id}/voters/{voterId}/link-sent',
  summary: 'Says that the organizer has sent a person of the event’s list their link',
  tags: ['management'],
  params: managedEventEndpoint.params.extend({ voterId: idSchema }),
  headers: managedEventEndpoint.headers,
  responses: {
    200: {
      description:
        'It is marked, once however many times it is said: the event as its organizer manages it. Nothing changes when the person is no longer on the list, as the event then shows.',
      schema: managedEventSchema,
    },
    400: { description: 'The request breaks the contract', schema: validationFailedSchema },
    401: { description: 'The request carries no credential', schema: unauthenticatedSchema },
    403: {
      description: 'The credential does not manage this event',
      schema: managementForbiddenSchema,
    },
    410: { description: 'The event was cancelled', schema: eventCancelledSchema },
    429: rateLimitedResponse,
    500: { description: 'The request failed unexpectedly', schema: internalErrorSchema },
  },
});
