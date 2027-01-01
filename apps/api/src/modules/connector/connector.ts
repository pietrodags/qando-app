import { AsyncLocalStorage } from 'node:async_hooks';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { connectorPath } from '@qando/contracts/auth';
import { Router } from 'express';
import { describeError, type ErrorLog } from '../../http/error-boundary.js';
import { noStore } from '../../http/no-store.js';
import { quota } from '../../http/quota.js';
import { noForeignPages, type Sessions } from '../../http/session.js';
import type { InterpretPhrase } from '../date-interpretations/interpret-phrase.js';
import type { NewEvents } from '../events/create-event.js';
import type { ManagedEvents } from '../management/managed-events.js';
import type { EventResults } from '../results/read-results.js';
import { cancelEventTool } from './cancel-event.js';
import { castVoteTool } from './cast-vote.js';
import { changeDeadlineTool } from './change-deadline.js';
import { closeVotingTool } from './close-voting.js';
import { confirmOptionTool } from './confirm-option.js';
import { confirmationCodes } from './confirmation-code.js';
import { createEventTool } from './create-event.js';
import { listEventsTool } from './list-events.js';
import { readDatesTool } from './read-dates.js';
import { readEventTool } from './read-event.js';
import { serverFor, type Caller } from './tool.js';

export type Served = (calling: Request) => Promise<Response>;

export type ServedFor = (calling: Request, caller: Caller) => Promise<Response>;

/**
 * Port to the access check (the sign-in library's, in `modules/auth`). A request without an
 * access token issued for the connector, or whose application is no longer connected to the
 * account, is answered by the check itself, with the `401` that says where to ask for access;
 * any other reaches `serve` as it came.
 */
export type ConnectorAccess = (serve: ServedFor) => Served;

interface UseCases {
  readonly managedEvents: ManagedEvents;
  readonly interpret: InterpretPhrase;
  readonly newEvents: NewEvents;
  readonly eventResults: EventResults;
}

interface Surroundings {
  readonly now: () => Date;
  readonly website: string;
  readonly logError: ErrorLog;
  readonly confirmationSecret: string;
}

type Failed = (error: unknown) => void;

/**
 * In bytes: twice what the web may send to create an event (`bodyLimit` in `events.ts`), the
 * largest call an assistant makes.
 */
const bodyLimit = 32 * 1024;

/**
 * The protocol posts each request, and its 2025 revisions listen with a `GET` and hang up with
 * a `DELETE`.
 */
const methods = new Set(['POST', 'GET', 'DELETE']);

/**
 * Answers the 2026-07-28 revision of the protocol and the 2025 ones, each request on its own: no
 * conversation is kept, so a `GET` or a `DELETE` is answered `405`. A request with any other
 * method goes on to the rest of the API, which has no route for it.
 *
 * A failure of the access check or of the protocol's handler is logged and answered `500` in the
 * protocol's own shape, without a word of what failed. A request the protocol refuses is an
 * answer and logs nothing: the handler reports both, and only what it reported before answering
 * `500` is a failure.
 */
export function connectorRouter(
  access: ConnectorAccess,
  sessions: Sessions,
  { managedEvents, interpret, newEvents, eventResults }: UseCases,
  { now, website, logError, confirmationSecret }: Surroundings,
): Router {
  const codes = confirmationCodes(confirmationSecret);
  const tools = [
    readDatesTool(interpret),
    createEventTool(newEvents, now, website),
    listEventsTool(managedEvents, now),
    readEventTool(managedEvents, eventResults, now, website),
    castVoteTool(managedEvents, now),
    confirmOptionTool(managedEvents, codes, now),
    changeDeadlineTool(managedEvents, now),
    closeVotingTool(managedEvents, now),
    cancelEventTool(managedEvents, codes, now),
  ];
  const calls = quota({ gapMs: 0, limit: 60, per: 'minute' }, now);
  const serving = new AsyncLocalStorage<{ caller: Caller; said: Error[]; failed: Failed }>();
  const connector = createMcpHandler(
    () => {
      const request = serving.getStore();
      // Stryker disable next-line all: the handler builds a server only while it serves a
      // request, so there is always one at hand; the check is for the compiler.
      if (!request) throw new Error('No request is being served');
      return serverFor(request.caller, { tools, calls, failed: request.failed, website });
    },
    { onerror: (error) => serving.getStore()?.said.push(error) },
  );
  return Router().all(
    connectorPath,
    (request, _response, next) => {
      next(methods.has(request.method) ? undefined : 'router');
    },
    noStore,
    noForeignPages(sessions),
    async (request, response) => {
      const failed: Failed = (error) => {
        logError({
          level: 'error',
          message: 'Request failed',
          method: request.method,
          route: connectorPath,
          ...describeError(error),
        });
      };
      const served = access(async (calling, caller) => {
        const said: Error[] = [];
        const answer = await serving.run({ caller, said, failed }, () => connector.fetch(calling));
        if (answer.status >= 500) failed(said.at(-1));
        // The protocol's handler marks an event stream only as not to be reused unchecked; no
        // answer is to be stored.
        if (answer.headers.has('Cache-Control')) {
          answer.headers.set('Cache-Control', 'no-store, no-transform');
        }
        return answer;
      });
      // The adapter makes an address of the `Host` it reads, and fails on one that makes none.
      // Nothing reads that address: the access check goes by the connector's public one.
      request.headers.host = 'connector';
      const answer = toNodeHandler(
        {
          fetch: async (calling) => {
            try {
              return await served(calling);
            } catch (error) {
              failed(error);
              throw error;
            }
          },
        },
        { maxRequestBodySize: bodyLimit },
      );
      await answer(request, response);
    },
  );
}
