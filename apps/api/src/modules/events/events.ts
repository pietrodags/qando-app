import {
  createEventEndpoint,
  type EventCreated,
  type EventProblem,
  type EventRejectedBody,
} from '@qando/contracts';
import { voterIdentityOf } from '@qando/domain';
import express, { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccountId, signedInOnly, type Sessions } from '../../http/session.js';
import { createEvent, type NewEvents } from './create-event.js';

/** Sixty options with times, a title, a name and a note are far below this. */
const bodyLimit = '16kb';

export function createEventRouter(
  newEvents: NewEvents,
  sessions: Sessions,
  now: () => Date,
): Router {
  const router = Router();
  router.post(
    routePath(createEventEndpoint),
    noStore,
    ...signedInOnly(sessions),
    express.json({ limit: bodyLimit }),
    async (request, response: Response<EventCreated | EventRejectedBody>) => {
      const read = readRequest(createEventEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const creation = await createEvent(
        newEvents,
        signedInAccountId(request),
        {
          managementToken: read.headers['x-management-token'],
          idempotencyKey: read.headers['idempotency-key'],
        },
        { ...read.body, voterIdentity: voterIdentityOf(read.body) },
        now(),
      );
      if (creation.status === 'rejected') {
        response.status(400).json(rejected(creation.problems));
        return;
      }
      response.status(201).json(creation.links);
    },
  );
  return router;
}

function rejected(problems: readonly EventProblem[]): EventRejectedBody {
  return {
    error: { code: 'VALIDATION_FAILED', message: 'The event was rejected', details: [...problems] },
  };
}
