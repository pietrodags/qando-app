import { type ErrorResponse, type FieldProblem } from '@qando/contracts';
import {
  cancelEventEndpoint,
  changeDeadlineEndpoint,
  changeVotersEndpoint,
  chooseVotersEndpoint,
  closeVotingEndpoint,
  confirmOptionEndpoint,
  managedEventEndpoint,
  managedEventSchema,
  markLinkSentEndpoint,
  organizerVoteEndpoint,
  replaceOptionsEndpoint,
  retryEmailEndpoint,
  type Cancellation,
  type EmailState,
  type ManagedEvent,
} from '@qando/contracts/management';
import express, { Router, type Request, type Response } from 'express';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccount } from '../../http/session.js';
import { cancelEvent, type EventCancellation } from './cancel-event.js';
import { castOrganizerVote, type OrganizerVoteCast } from './cast-organizer-vote.js';
import { changeDeadline, type DeadlineChange } from './change-deadline.js';
import { changeVoters, type VotersChange } from './change-voters.js';
import { chooseVoters, type VotersChoice } from './choose-voters.js';
import { closeVoting, type VotingClosure } from './close-voting.js';
import { confirmOption, type Confirmation } from './confirm-option.js';
import type { ManagedEvents, ManagementCredentials } from './managed-events.js';
import { markLinkSent } from './mark-link-sent.js';
import { readManagedEvent } from './read-managed-event.js';
import { replaceOptions, type OptionsChange } from './replace-options.js';
import { retryEmail, type EmailRetry } from './retry-email.js';

type ErrorAnswer =
  | ErrorResponse<typeof managedEventEndpoint>
  | ErrorResponse<typeof confirmOptionEndpoint>
  | ErrorResponse<typeof retryEmailEndpoint>
  | ErrorResponse<typeof cancelEventEndpoint>
  | ErrorResponse<typeof changeDeadlineEndpoint>
  | ErrorResponse<typeof closeVotingEndpoint>
  | ErrorResponse<typeof replaceOptionsEndpoint>
  | ErrorResponse<typeof organizerVoteEndpoint>
  | ErrorResponse<typeof chooseVotersEndpoint>
  | ErrorResponse<typeof changeVotersEndpoint>
  | ErrorResponse<typeof markLinkSentEndpoint>;

type ManagementResponse = Response<ManagedEvent | EmailState | Cancellation | ErrorAnswer['body']>;

type Outcome =
  | Confirmation
  | EmailRetry
  | EventCancellation
  | DeadlineChange
  | VotingClosure
  | OptionsChange
  | OrganizerVoteCast
  | VotersChoice
  | VotersChange;

type Refusal = Exclude<
  Outcome,
  { status: 'found' } | { status: 'retried' } | { status: 'deleted' }
>;

function refusalAnswer(refusal: Refusal): ErrorAnswer {
  switch (refusal.status) {
    case 'unauthenticated':
      return {
        status: 401,
        body: {
          error: {
            code: 'UNAUTHENTICATED',
            message: 'No credential to manage the event',
            details: [],
          },
        },
      };
    case 'forbidden':
      return {
        status: 403,
        body: {
          error: {
            code: 'FORBIDDEN',
            message: 'The credential does not manage this event',
            details: [],
          },
        },
      };
    case 'cancelled':
      return {
        status: 410,
        body: {
          error: {
            code: 'EVENT_CANCELLED',
            message: 'The event was cancelled',
            details: [],
            title: refusal.title,
          },
        },
      };
    case 'already-confirmed':
      return {
        status: 409,
        body: {
          error: {
            code: 'ALREADY_CONFIRMED',
            message: 'Another option is already confirmed',
            details: [],
          },
        },
      };
    case 'not-failed':
      return {
        status: 409,
        body: {
          error: {
            code: 'EMAIL_NOT_FAILED',
            message: 'Only a failed email is retried',
            details: [],
          },
        },
      };
    case 'voting-closed':
      return {
        status: 409,
        body: { error: { code: 'VOTING_CLOSED', message: 'Voting is closed', details: [] } },
      };
    case 'votes-exist':
      return {
        status: 409,
        body: { error: { code: 'VOTES_EXIST', message: 'Someone has voted', details: [] } },
      };
    case 'options-changed':
      return {
        status: 409,
        body: {
          error: {
            code: 'OPTIONS_CHANGED',
            message: 'The options were replaced since the page loaded',
            details: [],
          },
        },
      };
    case 'options-refused':
      return {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The options break a rule',
            details: [...refusal.problems],
          },
        },
      };
    case 'list-not-found':
      return {
        status: 409,
        body: {
          error: {
            code: 'LIST_NOT_FOUND',
            message: 'The session’s account keeps no such list',
            details: [],
          },
        },
      };
    case 'list-not-allowed':
      return {
        status: 409,
        body: {
          error: {
            code: 'LIST_NOT_ALLOWED',
            message: 'Only an event that asks for the name alone takes a list of who votes',
            details: [],
          },
        },
      };
    case 'voters-changed':
      return {
        status: 409,
        body: {
          error: {
            code: 'VOTERS_CHANGED',
            message: 'Who votes was changed since the page loaded',
            details: [],
          },
        },
      };
    case 'voter-has-voted':
      return {
        status: 409,
        body: {
          error: {
            code: 'VOTER_HAS_VOTED',
            message: 'Whoever has voted stays on the list',
            details: [],
          },
        },
      };
    case 'voters-refused':
      return {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The list of who votes breaks a rule',
            details: [...refusal.problems],
          },
        },
      };
    case 'vote-refused':
      return {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The vote was rejected',
            details: [...refusal.problems],
          },
        },
      };
    case 'deadline-refused':
      return {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The deadline cannot be chosen',
            details: [refusal.problem],
          },
        },
      };
  }
}

function answer(response: ManagementResponse, outcome: Outcome): void {
  if (outcome.status === 'found') {
    // Parsing keeps only what the contract shows.
    response.status(200).json(managedEventSchema.parse(outcome.event));
    return;
  }
  if (outcome.status === 'retried') {
    response.status(200).json(outcome.email);
    return;
  }
  if (outcome.status === 'deleted') {
    response.status(200).json({ title: outcome.title });
    return;
  }
  const refused = refusalAnswer(outcome);
  response.status(refused.status).json(refused.body);
}

function credentialsOf(
  request: Request,
  headers: { readonly 'x-management-token'?: string | undefined },
): ManagementCredentials {
  return { managementToken: headers['x-management-token'], accountId: signedInAccount(request) };
}

function answerContractBroken(response: ManagementResponse, problems: FieldProblem[]): void {
  response.status(400).json(contractBroken(problems));
}

/**
 * A confirmation names one option ID, a deadline one date: far below this, so nothing larger is
 * read.
 */
const bodyLimit = '1kb';

/** Sixty options, with the IDs they replace or the answers to them: far below this. */
const optionsBodyLimit = '16kb';

/**
 * Three hundred people who join take some 40 kB in an alphabet of four bytes a letter, and the IDs
 * of as many who leave, 12 kB.
 */
const votersBodyLimit = '64kb';

/**
 * `:id` is the participation ID of the link. The management token travels in
 * `X-Management-Token`, never in the URL; the owner's session grants the same, read by
 * `sessionReader` in front of these routes.
 */
export function managementRouter(managedEvents: ManagedEvents, now: () => Date): Router {
  const router = Router();
  router.use(routePath(managedEventEndpoint), (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get(routePath(managedEventEndpoint), async (request, response: ManagementResponse) => {
    const read = readRequest(managedEventEndpoint, request);
    if (!read.ok) {
      answerContractBroken(response, read.problems);
      return;
    }
    const credentials = credentialsOf(request, read.headers);
    answer(response, await readManagedEvent(managedEvents, read.params.id, credentials, now));
  });

  router.post(
    routePath(confirmOptionEndpoint),
    express.json({ limit: bodyLimit }),
    async (request, response: ManagementResponse) => {
      const read = readRequest(confirmOptionEndpoint, request);
      if (!read.ok) {
        answerContractBroken(response, read.problems);
        return;
      }
      const credentials = credentialsOf(request, read.headers);
      answer(
        response,
        await confirmOption(managedEvents, read.params.id, credentials, read.body.optionId, now),
      );
    },
  );

  router.patch(
    routePath(changeDeadlineEndpoint),
    express.json({ limit: bodyLimit }),
    async (request, response: ManagementResponse) => {
      const read = readRequest(changeDeadlineEndpoint, request);
      if (!read.ok) {
        answerContractBroken(response, read.problems);
        return;
      }
      const credentials = credentialsOf(request, read.headers);
      answer(
        response,
        await changeDeadline(managedEvents, read.params.id, credentials, read.body.deadline, now),
      );
    },
  );

  router.put(
    routePath(replaceOptionsEndpoint),
    express.json({ limit: optionsBodyLimit }),
    async (request, response: ManagementResponse) => {
      const read = readRequest(replaceOptionsEndpoint, request);
      if (!read.ok) {
        answerContractBroken(response, read.problems);
        return;
      }
      const credentials = credentialsOf(request, read.headers);
      answer(
        response,
        await replaceOptions(managedEvents, read.params.id, credentials, read.body, now),
      );
    },
  );

  router.put(
    routePath(organizerVoteEndpoint),
    express.json({ limit: optionsBodyLimit }),
    async (request, response: ManagementResponse) => {
      const read = readRequest(organizerVoteEndpoint, request);
      if (!read.ok) {
        answerContractBroken(response, read.problems);
        return;
      }
      const credentials = credentialsOf(request, read.headers);
      const vote = { votes: read.body.votes, heldToken: read.headers['x-vote-token'] };
      answer(
        response,
        await castOrganizerVote(managedEvents, read.params.id, credentials, vote, now),
      );
    },
  );

  router.put(
    routePath(chooseVotersEndpoint),
    express.json({ limit: votersBodyLimit }),
    async (request, response: ManagementResponse) => {
      const read = readRequest(chooseVotersEndpoint, request);
      if (!read.ok) {
        answerContractBroken(response, read.problems);
        return;
      }
      const credentials = credentialsOf(request, read.headers);
      answer(
        response,
        await chooseVoters(managedEvents, read.params.id, credentials, read.body, now),
      );
    },
  );

  router.patch(
    routePath(changeVotersEndpoint),
    express.json({ limit: votersBodyLimit }),
    async (request, response: ManagementResponse) => {
      const read = readRequest(changeVotersEndpoint, request);
      if (!read.ok) {
        answerContractBroken(response, read.problems);
        return;
      }
      const credentials = credentialsOf(request, read.headers);
      answer(
        response,
        await changeVoters(managedEvents, read.params.id, credentials, read.body, now),
      );
    },
  );

  router.put(routePath(markLinkSentEndpoint), async (request, response: ManagementResponse) => {
    const read = readRequest(markLinkSentEndpoint, request);
    if (!read.ok) {
      answerContractBroken(response, read.problems);
      return;
    }
    const { id, voterId } = read.params;
    const credentials = credentialsOf(request, read.headers);
    answer(response, await markLinkSent(managedEvents, id, credentials, voterId, now));
  });

  router.post(routePath(closeVotingEndpoint), async (request, response: ManagementResponse) => {
    const read = readRequest(closeVotingEndpoint, request);
    if (!read.ok) {
      answerContractBroken(response, read.problems);
      return;
    }
    const credentials = credentialsOf(request, read.headers);
    answer(response, await closeVoting(managedEvents, read.params.id, credentials, now));
  });

  router.post(routePath(retryEmailEndpoint), async (request, response: ManagementResponse) => {
    const read = readRequest(retryEmailEndpoint, request);
    if (!read.ok) {
      answerContractBroken(response, read.problems);
      return;
    }
    const { id, type } = read.params;
    const credentials = credentialsOf(request, read.headers);
    answer(response, await retryEmail(managedEvents, id, credentials, type, now));
  });

  router.delete(routePath(cancelEventEndpoint), async (request, response: ManagementResponse) => {
    const read = readRequest(cancelEventEndpoint, request);
    if (!read.ok) {
      answerContractBroken(response, read.problems);
      return;
    }
    const credentials = credentialsOf(request, read.headers);
    answer(response, await cancelEvent(managedEvents, read.params.id, credentials));
  });

  return router;
}
