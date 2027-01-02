import express from 'express';
import pg from 'pg';
import { createApp } from './app.js';
import { createDatabase } from './db/database.js';
import { createDatabaseCheck } from './db/database-check.js';
import { describeError, logToStandardError } from './http/error-boundary.js';
import { smtpEmail, type SendEmail } from './email/email.js';
import { composeEventEmail } from './email/event-emails.js';
import { emailOutbox, type OutboxLogEntry } from './email/outbox.js';
import { runEvery } from './email/run-every.js';
import { testClock } from './http/test-clock.js';
import {
  authorizationServerOf,
  connectionRequestsOf,
  connectorAccessOf,
  createAuth,
  googleSignInOf,
  emailCodesOf,
  sessionsOf,
  type AuthLogEntry,
} from './modules/auth/auth.js';
import { createAccountNames } from './modules/auth/account-names-repository.js';
import { connectedApplicationsOf } from './modules/auth/account-connections.js';
import { exampleApplications } from './modules/auth/example-applications.js';
import { createNewEvents } from './modules/events/new-events-repository.js';
import { createManagedEvents } from './modules/management/managed-events-repository.js';
import { createParticipations } from './modules/participations/participations-repository.js';
import { voterFingerprints } from './modules/participations/voter-fingerprints.js';
import { voterTokens } from './modules/participations/voter-tokens.js';
import { createPublicEvents } from './modules/public-events/public-events-repository.js';
import { geminiEditor } from './phrase-editor/gemini-editor.js';
import { phraseEditor, type PhraseEditLogEntry } from './phrase-editor/phrase-editor.js';
import { createEventResults } from './modules/results/results-repository.js';
import { createVoterLists } from './modules/voter-lists/voter-lists-repository.js';
import { deleteExpired } from './retention/delete-expired.js';

const port = Number(process.env.PORT ?? 3000);
const databaseUrl = process.env.DATABASE_URL;
const authSecret = process.env.BETTER_AUTH_SECRET;
const publicUrl = process.env.BETTER_AUTH_URL;

if (!authSecret || !publicUrl) {
  console.error('BETTER_AUTH_SECRET and BETTER_AUTH_URL must be set: no session could be read');
  process.exit(1);
}

if (!databaseUrl) {
  console.warn('DATABASE_URL is not set: /api/health will report the database as down');
}

const pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
pool.on('error', (error) => {
  console.error('Idle database connection failed', error);
});

const checkDatabase = databaseUrl ? createDatabaseCheck(pool) : () => Promise.resolve(false);

const db = createDatabase(pool);

// A local sink in development sets `SMTP_SECURE=false` and no user.
const smtpHost = process.env.SMTP_HOST;
const sendEmail: SendEmail = smtpHost
  ? smtpEmail({
      host: smtpHost,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE !== 'false',
      user: process.env.SMTP_USER,
      password: process.env.SMTP_PASSWORD,
      from: process.env.MAIL_FROM ?? 'qando <no-reply@qando.app>',
    })
  : () => Promise.reject(new Error('SMTP_HOST is not set'));

if (!smtpHost) {
  console.warn('SMTP_HOST is not set: no sign-in code or event email can be delivered');
}

const log = (entry: AuthLogEntry | PhraseEditLogEntry | OutboxLogEntry) => {
  console.error(JSON.stringify(entry));
};

const geminiKey = process.env.GEMINI_API_KEY;

if (!geminiKey) {
  console.warn('GEMINI_API_KEY is not set: date phrases are read as written, never copy-edited');
}

const googleId = process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!googleId || !googleSecret) {
  console.warn(
    'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set: nobody can sign in with Google',
  );
}

const fingerprintOf = voterFingerprints(authSecret);
const auth = createAuth({
  fingerprintOf,
  db,
  secret: authSecret,
  baseURL: publicUrl,
  log,
  ...(process.env.QANDO_TEST_APPLICATIONS === 'on' && {
    fetchApplicationDocument: exampleApplications,
  }),
  ...(googleId &&
    googleSecret && {
      google: {
        clientId: googleId,
        clientSecret: googleSecret,
        ...(process.env.QANDO_TEST_GOOGLE && { tokenUrl: process.env.QANDO_TEST_GOOGLE }),
      },
    }),
});
await auth.started();

const clock = process.env.QANDO_TEST_CLOCK === 'on' ? testClock(() => new Date()) : undefined;
const now = clock?.now ?? (() => new Date());

const outbox = emailOutbox({ db, sendEmail, compose: composeEventEmail(publicUrl), now, log });

const codes = emailCodesOf(auth, { sendEmail, log });

const tokens = voterTokens(authSecret);

const app = createApp({
  checkDatabase,
  publicEvents: createPublicEvents(db),
  participations: createParticipations(db, fingerprintOf, tokens),
  results: createEventResults(db, fingerprintOf),
  managedEvents: createManagedEvents(db, fingerprintOf, tokens),
  newEvents: createNewEvents(db, now),
  sessions: sessionsOf(auth),
  signInCodes: codes.signInCodes,
  voterCodes: codes.voterCodes,
  googleSignIn: googleSignInOf(auth, { log }),
  accountNames: createAccountNames(db),
  accountDeletion: codes.accountDeletion,
  authorizationServer: authorizationServerOf(auth),
  connectionRequests: connectionRequestsOf(auth, db),
  connectorAccess: connectorAccessOf(auth, db),
  derivationSecret: authSecret,
  fingerprintOf,
  connectedApplications: connectedApplicationsOf(db),
  voterLists: createVoterLists(db),
  editPhrase: phraseEditor(geminiKey ? geminiEditor({ apiKey: geminiKey }) : undefined, log),
  now,
  publicUrl,
  logError: logToStandardError,
});

// On the test clock the outbox never sends on its own: every scenario's deadline is past by the
// real time, so it would send each email at once. A scenario sends what is due at its own time,
// to its own addresses (`{ "to": [...] }`), through this route instead: the scenarios share the
// database, and one at a later time would otherwise send another's emails before it is ready.
const sendDueRoute = express
  .Router()
  .post('/api/test/send-due-emails', express.json(), async (request, response) => {
    const { to } = (request.body ?? {}) as { to?: unknown };
    if (!Array.isArray(to) || !to.every((address) => typeof address === 'string')) {
      response.sendStatus(400);
      return;
    }
    await outbox.sendDue(undefined, to);
    response.sendStatus(204);
  });

const server = (clock ? express().use(clock.readRequestClock, sendDueRoute, app) : app).listen(
  port,
  () => {
    console.log(`API listening on port ${port}${clock ? ' with the test clock' : ''}`);
  },
);

const sending = clock
  ? undefined
  : runEvery(
      30_000,
      (stopping) => outbox.sendDue(stopping),
      (error) => {
        console.error(
          JSON.stringify({
            level: 'error',
            message: 'Emails not sent: the database could not be reached',
            ...describeError(error),
          }),
        );
      },
    );

// Never on the test clock: the acceptance tests' events are dated by the time each scenario
// names, and the real time would delete them.
const deleting = clock
  ? undefined
  : runEvery(
      60 * 60_000,
      async () => {
        const deleted = await deleteExpired(db, now());
        console.log(JSON.stringify({ level: 'info', message: 'Expired data deleted', ...deleted }));
      },
      (error) => {
        console.error(
          JSON.stringify({
            level: 'error',
            message: 'Expired data not deleted: left for the next run',
            ...describeError(error),
          }),
        );
      },
    );

process.on('SIGTERM', () => {
  const served = new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
  void Promise.all([served, sending?.stop(), deleting?.stop()]).then(() => pool.end());
});
