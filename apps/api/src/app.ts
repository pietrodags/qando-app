import express, { type Express, type RequestHandler } from 'express';
import { managedEventEndpoint } from '@qando/contracts/management';
import { publicEventEndpoint } from '@qando/contracts/public-events';
import { resultsEndpoint } from '@qando/contracts/results';
import { errorBoundary, type ErrorLog } from './http/error-boundary.js';
import { capabilityRateLimit } from './http/rate-limit.js';
import { routePath } from './http/route-path.js';
import { sessionReader, type Sessions } from './http/session.js';
import { trustedProxies } from './http/trusted-proxies.js';
import { accountNameRouter, type AccountNames } from './modules/auth/account-name.js';
import { accountDeletionRouter, type AccountDeletion } from './modules/auth/account-deletion.js';
import {
  connectedApplicationsRouter,
  type ConnectedApplications,
} from './modules/auth/connected-applications.js';
import {
  connectingApplicationRouter,
  type ConnectionRequests,
} from './modules/auth/connecting-application.js';
import { googleSignInRouter, type GoogleSignIn } from './modules/auth/google-sign-in.js';
import { signInRouter, type SignInCodes } from './modules/auth/sign-in.js';
import { sessionRouter } from './modules/auth/session.js';
import { signOutRouter } from './modules/auth/sign-out.js';
import { connectorRouter, type ConnectorAccess } from './modules/connector/connector.js';
import { dateInterpretationsRouter } from './modules/date-interpretations/date-interpretations.js';
import { phraseInterpreter } from './modules/date-interpretations/interpret-phrase.js';
import { docsRouter } from './modules/docs/docs.js';
import type { NewEvents } from './modules/events/create-event.js';
import { createEventRouter } from './modules/events/events.js';
import { healthRouter, type DatabaseCheck } from './modules/health/health.js';
import type { ManagedEvents } from './modules/management/managed-events.js';
import { managementRouter } from './modules/management/management.js';
import { myEventsRouter } from './modules/management/my-events.js';
import {
  participationsRouter,
  type Participations,
} from './modules/participations/participations.js';
import { voterEmailRouter, type VoterCodes } from './modules/participations/voter-email.js';
import type { FingerprintOf } from './modules/participations/voter-fingerprints.js';
import type { EditPhrase } from './phrase-editor/phrase-editor.js';
import { publicEventsRouter, type PublicEvents } from './modules/public-events/public-events.js';
import type { EventResults } from './modules/results/read-results.js';
import { resultsRouter } from './modules/results/results.js';
import { voterListsRouter, type VoterLists } from './modules/voter-lists/voter-lists.js';

export interface AppDependencies {
  checkDatabase: DatabaseCheck;
  publicEvents: PublicEvents;
  participations: Participations;
  voterCodes: VoterCodes;
  results: EventResults;
  managedEvents: ManagedEvents;
  newEvents: NewEvents;
  sessions: Sessions;
  signInCodes: SignInCodes;
  googleSignIn: GoogleSignIn;
  accountNames: AccountNames;
  accountDeletion: AccountDeletion;
  authorizationServer: RequestHandler;
  connectionRequests: ConnectionRequests;
  connectorAccess: ConnectorAccess;
  derivationSecret: string;
  /**
   * The one `managedEvents` is made with: a vote cast with the account's email through the
   * participation link is otherwise not found as the organizer's.
   */
  fingerprintOf: FingerprintOf;
  connectedApplications: ConnectedApplications;
  voterLists: VoterLists;
  editPhrase: EditPhrase;
  now: () => Date;
  publicUrl: string;
  logError: ErrorLog;
}

export function createApp({
  checkDatabase,
  publicEvents,
  participations,
  voterCodes,
  results,
  managedEvents,
  newEvents,
  sessions,
  signInCodes,
  googleSignIn,
  accountNames,
  accountDeletion,
  authorizationServer,
  connectionRequests,
  connectorAccess,
  derivationSecret,
  fingerprintOf,
  connectedApplications,
  voterLists,
  editPhrase,
  now,
  publicUrl,
  logError,
}: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustedProxies);
  app.use('/api/health', healthRouter(checkDatabase));
  // Before every router that reads a body: the token route takes a form, which the sign-in
  // library reads itself.
  app.use(authorizationServer);
  app.use(signInRouter(signInCodes, sessions, now));
  app.use(googleSignInRouter(googleSignIn, sessions));
  app.use(signOutRouter(sessions));
  app.use(sessionRouter(sessions));
  app.use(accountNameRouter(accountNames, sessions));
  app.use(accountDeletionRouter(accountDeletion, sessions, now));
  app.use(connectingApplicationRouter(connectionRequests, sessions));
  app.use(connectedApplicationsRouter(connectedApplications, sessions));
  app.use(voterListsRouter(voterLists, sessions));
  const interpret = phraseInterpreter(editPhrase, now);
  app.use(
    connectorRouter(
      connectorAccess,
      sessions,
      { managedEvents, interpret, newEvents, eventResults: results },
      { now, website: publicUrl, logError, confirmationSecret: derivationSecret },
    ),
  );
  app.use(dateInterpretationsRouter(interpret, sessions));
  // The voting endpoints live under the public event's path, so they share its count.
  const capabilityLimit = capabilityRateLimit();
  app.use(routePath(publicEventEndpoint), capabilityLimit);
  app.use(routePath(resultsEndpoint), capabilityLimit);
  app.use(routePath(managedEventEndpoint), capabilityLimit, ...sessionReader(sessions));
  app.use(publicEventsRouter(publicEvents, now));
  app.use(participationsRouter(participations, now));
  app.use(
    voterEmailRouter({
      participations,
      codes: voterCodes,
      fingerprintOf,
      sessions,
      now,
    }),
  );
  app.use(resultsRouter(results, now));
  app.use(managementRouter(managedEvents, now));
  app.use(myEventsRouter(managedEvents, sessions, now));
  app.use(createEventRouter(newEvents, sessions, now));
  app.use('/api', docsRouter());
  app.use(errorBoundary(logError));
  return app;
}
