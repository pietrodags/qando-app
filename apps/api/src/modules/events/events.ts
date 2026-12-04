import {
  createEventEndpoint,
  organizerNameEndpoint,
  type EventCreated,
  type EventProblem,
  type EventRejectedBody,
  type OrganizerName,
} from '@qando/contracts';
import express, { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccountId, signedInOnly, type Sessions } from '../../http/session.js';
import { createEvent, type NewEvents } from './create-event.js';

/** Sixty options with times, a title, a name and a note are far below this. */
const bodyLimit = '16kb';

/** No body is read without a session. */
export function createEventRouter(
  newEvents: NewEvents,
  sessions: Sessions,
  now: () => Date,
): Router {
  const router = Router();
  router.get(
    routePath(organizerNameEndpoint),
    noStore,
    ...signedInOnly(sessions),
    async (request, response: Response<OrganizerName>) => {
      const name = await newEvents.lastOrganizerName(signedInAccountId(request));
      response.status(200).json({ organizerName: name ?? null });
    },
  );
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
        read.headers['x-management-token'],
        read.body,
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
