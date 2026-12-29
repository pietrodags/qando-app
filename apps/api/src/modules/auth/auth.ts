import { createHash, timingSafeEqual } from 'node:crypto';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp, requireMcpAuth } from '@better-auth/mcp';
import { createResourceServerChallenge, verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { connectorPath, googleEmailNotVouched, googleSignInFailed } from '@qando/contracts';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, isAPIError } from 'better-auth/api';
import { getSessionCookie } from 'better-auth/cookies';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { emailOTP, jwt } from 'better-auth/plugins';
import { eq, inArray } from 'drizzle-orm';
import { Router, type RequestHandler } from 'express';
import type { Database } from '../../db/database.js';
import type { EmailContent, SendEmail } from '../../email/email.js';
import { describeError, type ErrorLogEntry } from '../../http/error-boundary.js';
import { requestLimit } from '../../http/rate-limit.js';
import { sessionDays, type Sessions } from '../../http/session.js';
import {
  accounts,
  oauthAccessTokens,
  oauthClientAssertions,
  oauthClientResources,
  oauthClients,
  oauthConsents,
  oauthRefreshTokens,
  oauthResources,
  sessions,
  signingKeys,
  users,
  verifications,
} from '../../db/schema.js';
import type { AccountDeletion } from './account-deletion.js';
import type { ConnectionRequests } from './connecting-application.js';
import { consentsWrittenOver } from './consents-written-over.js';
import { consentsOf, onlyWhileConnected } from './account-connections.js';
import { applicationShown } from './application-shown.js';
import type { ConnectorAccess } from '../connector/connector.js';
import { ballotIn } from '../participations/participations-repository.js';
import type { VoterCodes } from '../participations/voter-email.js';
import type { FingerprintOf } from '../management/organizers-vote.js';
import { askedAgain } from './connection-request.js';
import { deleteAccount } from './delete-account.js';
import { googleAccounts, googleProvider, type GoogleCredentials } from './google-accounts.js';
import { googleReturnPath, type GoogleReturn, type GoogleSignIn } from './google-sign-in.js';
import {
  deletionCodeEmail,
  signInCodeEmail,
  voterCodeEmail,
  type SignInCodeEmailData,
} from './sign-in-code-email.js';
import type { CodeDelivery } from './code-sending.js';
import type { CodeRefusal, SignInCodes } from './sign-in.js';
import { wholeRequests, type Queries } from './whole-requests.js';

export interface AuthDependencies {
  readonly db: Database;
  /**
   * Signs the session cookies and the requests to connect, and encrypts the stored key that signs
   * tokens: at least 32 random characters, the same on every instance.
   */
  readonly secret: string;
  readonly fingerprintOf: FingerprintOf;
  /**
   * The public address of qando's pages and API (`https://qando.app`): Better Auth builds its
   * URLs from it, trusts only pages of its origin, and marks the cookies `Secure` over HTTPS.
   * HTTPS, or HTTP on this computer (`http://localhost:4200`): tokens are issued for an address
   * under it, and Better Auth takes no other, so `createAuth` throws.
   */
  readonly baseURL: string;
  readonly log: (entry: AuthLogEntry) => void;
  /**
   * Reads the document an application publishes about itself at its own address. Left out, it
   * is the library's own transport: HTTPS only, public addresses only, redirects never followed,
   * and at most 120 fetches a minute (30 a site), which keep it from being used to flood other
   * servers. Tests give their own, which answers from memory, so nothing leaves the computer and
   * no fetch is limited: an acceptance run connects more new applications in a minute than that.
   */
  readonly fetchApplicationDocument?: ApplicationDocumentFetch;
  readonly google?: GoogleCredentials;
}

type ApplicationDocumentFetch = Parameters<typeof cimd>[0]['fetchClientMetadataResource'];

const unlimitedFetches = {
  maximumConcurrentFetches: Number.MAX_SAFE_INTEGER,
  maximumConcurrentFetchesPerOrigin: Number.MAX_SAFE_INTEGER,
  maximumFetchesPerMinute: Number.MAX_SAFE_INTEGER,
  maximumFetchesPerOriginPerMinute: Number.MAX_SAFE_INTEGER,
} as const;

/**
 * Never the error's message or its arguments: a failed query quotes its parameters, among them
 * a session token or an email, and a failed delivery may quote the address.
 */
export type AuthLogEntry = {
  readonly level: 'error' | 'warn';
  readonly message:
    'Authentication problem' | 'Sign-in code not delivered' | 'Voter’s code not delivered';
} & Partial<Pick<ErrorLogEntry, 'error' | 'cause' | 'code' | 'stack'>>;

const cookiePrefix = 'qando';

/** Wrong tries a code allows; the next try, even with the right code, finds it void. */
const allowedAttempts = 5;

const day = 24 * 60 * 60;

const basePath = '/api/auth';

const connectPath = `${basePath}/oauth2/authorize`;

const consentPage = '/connect';

const tokenPath = `${basePath}/oauth2/token`;

const handBackPath = `${basePath}/oauth2/revoke`;

const presentedTwice = {
  error: 'invalid_client',
  error_description: 'client assertion jti has already been used',
};

const noTokenFound = JSON.stringify({
  error_description: 'token not found',
  error: 'invalid_request',
});

type Handler = (request: Request) => Promise<Response>;

/**
 * Not the consent page's answer: it names an application within the request to connect it
 * answers, signed 10 minutes before at most.
 */
const namingAnApplication = new Set([connectPath, tokenPath, handBackPath]);

/**
 * Every application the request names, as Better Auth takes one of them by its own order:
 * dating them all leaves no way for the two to differ. The subject of a signed statement is
 * read unchecked: it is only dated.
 */
async function applicationsNamedBy(request: Request): Promise<string[]> {
  const named: (string | undefined)[] = new URL(request.url).searchParams.getAll('client_id');
  if (request.method === 'POST') {
    const form = new URLSearchParams(await request.clone().text());
    named.push(...form.getAll('client_id'), ...form.getAll('client_assertion').map(subjectOf));
  }
  return named.filter((name): name is string => name !== undefined && name !== '');
}

function subjectOf(statement: string): string | undefined {
  try {
    const { sub } = JSON.parse(
      Buffer.from(statement.split('.')[1] ?? '', 'base64url').toString(),
    ) as { sub?: unknown };
    return typeof sub === 'string' ? sub : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Answers a hand-back as its rules ask (RFC 7009) where Better Auth alone does not. What the
 * request says its token is is left out, so that Better Auth looks for it as every kind it
 * knows. And a token there is nothing to hand back of (one the server does not know, one
 * handed back already) is answered as done. Only that answer of Better Auth's, compared as it
 * is sent: any other refusal, or that one worded otherwise after an upgrade, stays a refusal.
 */
const handingBack =
  (handler: Handler): Handler =>
  async (asked) => {
    const form = new URLSearchParams(await asked.text());
    form.delete('token_type_hint');
    const answer = await handler(new Request(asked, { body: form.toString() }));
    return (await answer.clone().text()) === noTokenFound
      ? new Response(null, { status: 200 })
      : answer;
  };

/**
 * Without `offline_access` no refresh token is issued. No `openid`: qando is not an identity
 * provider.
 */
const applicationScopes = ['events:read', 'events:manage', 'offline_access'];

/**
 * The codes of the errors that anyone can cause by opening the address Google sends the browser
 * back to, with a sign-in or a code made up, used, expired or another browser's.
 */
const ofTheRequest = new Set([
  'state_mismatch',
  'state_security_mismatch',
  'invalid_grant',
  // PostgreSQL's, for a text with a NUL character.
  '22021',
]);

/**
 * Which of Better Auth's routes are served, `authorizationServerOf` and `googleSignInOf` say. Of
 * them, a token request and one that hands a refresh token back are whole (`WholeRequests`):
 * theirs are the writes that cost an application its connection, or leave it one it gave up, and
 * every wait of theirs for another server goes through the `fetchClientMetadataResource` given to
 * `cimd`, before which the request gives its connection back.
 */
export function createAuth({
  db,
  secret,
  fingerprintOf,
  baseURL,
  log,
  fetchApplicationDocument,
  google,
}: AuthDependencies) {
  const whole = wholeRequests(db);
  const issuedFor = `${baseURL}${connectorPath}`;
  const recordUse = async ({ userId, updatedAt }: { userId: string; updatedAt: Date }) => {
    await whole.write((queries) =>
      queries.update(users).set({ lastSeenAt: updatedAt }).where(eq(users.id, userId)),
    );
  };
  // The scheduled deletion (`deleteNoLongerKept`) deletes the expired codes, never a request:
  // once a minute Better Auth would delete every expired code of every sign-in in whichever
  // request reads a code, and hold them there until it is over, after the account's row in a code
  // exchange and before it in a sign-in, so two such requests could each wait for the other. A
  // request still deletes its own code, and every reader of a code refuses it once expired,
  // deleted or not.
  // Typed as Better Auth's own setting: a plugin declares only the part of it that it reads.
  const verification: BetterAuthOptions['verification'] = { disableCleanup: true };
  const auth = betterAuth({
    secret,
    baseURL,
    basePath,
    // A line without an error is a notice, mostly a request Better Auth refuses, which anyone
    // can send (a page of another site, an address of another site to return to): logged, a
    // line would stop meaning that something is broken. So are the errors of `ofTheRequest`.
    logger: {
      level: 'warn',
      log: (level, _message, ...args: unknown[]) => {
        const error = args.find((arg) => arg instanceof Error);
        if (error === undefined) return;
        const described = describeError(error);
        const codes = [(error as { code?: unknown }).code, described.code];
        if (codes.some((code) => ofTheRequest.has(String(code)))) return;
        log({
          level: level === 'error' ? 'error' : 'warn',
          message: 'Authentication problem',
          ...described,
        });
      },
    },
    session: { expiresIn: sessionDays * day, updateAge: day },
    verification,
    // Thrown to the API, which answers and logs a failure as any other: Better Auth would print
    // it whole, with the query that failed and its values, and answer an empty body. A request
    // to connect that is refused and cannot return to its application (a return address its
    // document does not list, something asked that qando has not) sends the browser to the
    // consent page with the reason and no request, where the page says to start again from the
    // application: Better Auth's own page for it is not served. A path alone, so the browser
    // stays on the site it asked.
    onAPIError: { throw: true, errorURL: consentPage },
    // Better Auth's own limit reads no client address behind the hosting's proxies, so it would
    // count every caller as one: qando limits the routes it serves itself.
    rateLimit: { enabled: false },
    advanced: {
      cookiePrefix,
      // Better Auth skips its Origin check when NODE_ENV is `test`: it is kept on everywhere, so
      // the tests check what production does.
      disableOriginCheck: false,
    },
    // Better Auth copies the IP address and the browser of the request that signs in into the
    // session: qando promises not to keep them.
    databaseHooks: {
      session: {
        create: {
          before: () => Promise.resolve({ data: { ipAddress: '', userAgent: '' } }),
          after: recordUse,
        },
        update: { after: recordUse },
      },
    },
    database: consentsWrittenOver(
      whole.adapter(
        (queries) =>
          onlyWhileConnected(
            queries,
            drizzleAdapter(queries, {
              provider: 'pg',
              // Every table of every plugin, each under its model's name in the plural (`jwkss`
              // for the signing keys' `jwks`): with one missing, Better Auth fails whatever it
              // is asked.
              schema: {
                users,
                sessions,
                accounts,
                verifications,
                jwkss: signingKeys,
                oauthClients,
                oauthResources,
                oauthClientResources,
                oauthRefreshTokens,
                oauthAccessTokens,
                oauthConsents,
                oauthClientAssertions,
              },
              usePlural: true,
              transaction: true,
            }),
          ),
        // By Better Auth's names: a request's code, and its refresh token, which it asks for by
        // its `token` to renew its access or to hand the token back. In turns, so that of two
        // renewals sent at once (two workers of an assistant that find the access expired) the
        // second reads what the first left: left alone both read the token as unused, and the
        // one that loses is refused as if the connection were gone.
        [{ model: 'verification' }, { model: 'oauthRefreshToken', inTurnsBy: 'token' }],
        // The proof an application that signs its requests presents with each, taken once.
        // Better Auth records it as used while it identifies the application, before the
        // request is whole: left alone, the proof of a request that failed midway stays used
        // and the same request, sent again, is refused. One presented twice is refused in
        // Better Auth's words whatever Better Auth makes of the failed call: on the hand-back
        // route it would answer it as a token it does not find.
        {
          model: 'oauthClientAssertion',
          storedAlready: () => new APIError('BAD_REQUEST', presentedTwice),
          refusal: () => Response.json(presentedTwice, { status: 400 }),
        },
      ),
    ),
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 10 * 60,
        allowedAttempts,
        storeOTP: 'hashed',
        // None of Better Auth's sign-in routes is served: qando's own route creates the code and
        // delivers it (`emailCodesOf`), so a failed delivery reaches the page.
        sendVerificationOTP: () =>
          Promise.reject(new Error('Sign-in codes are delivered by qando’s own route')),
      }),
      googleAccounts(
        (email, work) => whole.inTurn(storedCodeOf(signingIn(email)), work),
        google,
        fingerprintOf,
      ),
      // Reading a session signs no token for the browser: only applications get tokens.
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: '/sign-in',
        consentPage,
        resource: issuedFor,
        scopes: applicationScopes,
        // An application connects for an account and renews its access; none acts on its own.
        grantTypes: ['authorization_code', 'refresh_token'],
        accessTokenExpiresIn: 60 * 60,
        // From its last use: each renewal replaces it and starts the 30 days again.
        refreshTokenExpiresIn: 30 * day,
        // Better Auth's only call each time a token is given or renewed, with the account at
        // hand: using qando through an assistant is a use of the account too. It adds nothing
        // to the answer.
        customTokenResponseFields: async ({ user }) => {
          if (user) await recordUse({ userId: user.id, updatedAt: new Date() });
          return {};
        },
      }),
      // An application says who it is with a document at its own address; registering stays off.
      cimd({
        fetchClientMetadataResource: (...asked) =>
          whole.waiting(async () =>
            (fetchApplicationDocument ?? fetchClientMetadataResource)(...asked),
          ),
        ...(fetchApplicationDocument !== undefined && { metadataFetchPolicy: unlimitedFetches }),
        // The rules assistants' connectors follow: a document must say the application's name
        // and where it returns to, or the application is refused.
        metadataProfile: 'mcp-2026-07-28',
      }),
    ],
  });
  const wholeRequest = whole.asOne(auth.handler);
  const handBack = handingBack(wholeRequest);
  // A request dates the applications it names before Better Auth reads one: the scheduled
  // deletion takes an application nobody is connected to only a day after the last request
  // that named it (`deleteNoLongerKept`), so never one a request is using. Better Auth reads
  // the row and then, at times, the application's document over the network, and stores that
  // over the row: deleted meanwhile, the request would fail. The date is the one Better Auth
  // sets when it reads the document again, and reads only to serve a stored document when a new
  // read fails, which stays off.
  const dateTheApplication = async (request: Request) => {
    const named = await applicationsNamedBy(request);
    if (named.length === 0) return;
    await db
      .update(oauthClients)
      .set({ updatedAt: new Date() })
      .where(inArray(oauthClients.clientId, named));
  };
  // A request to connect or for tokens that names nothing it asks access to (`resource`, an
  // empty one names nothing) asks for the connector, all qando gives access to: the rules leave
  // that default to the server (RFC 8707). Better Auth would give it a token for no address,
  // which the connector refuses. On the token route too, so that a refresh token given for no
  // address renews into the connector's tokens, and from then on is the connector's.
  const forTheConnector = async (request: Request): Promise<Request> => {
    const address = new URL(request.url);
    if (address.pathname === connectPath) {
      askForTheConnector(address.searchParams);
      return new Request(address, request);
    }
    // The token route takes only a form; any other body is refused as it came.
    const type = request.headers.get('content-type')?.toLowerCase();
    if (!type?.includes('application/x-www-form-urlencoded')) return request;
    const form = new URLSearchParams(await request.clone().text());
    askForTheConnector(form);
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    return new Request(request, { headers, body: form.toString() });
  };
  const askForTheConnector = (asked: URLSearchParams): void => {
    if (asked.getAll('resource').some((named) => named !== '')) return;
    asked.set('resource', issuedFor);
  };
  return {
    ...auth,
    handler: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (namingAnApplication.has(path)) await dateTheApplication(request);
      if (path === handBackPath) return handBack(request);
      if (path === connectPath) return auth.handler(await forTheConnector(request));
      if (path === tokenPath) return wholeRequest(await forTheConnector(request));
      return auth.handler(request);
    },
    /**
     * Fails if what tokens are issued for is not stored once Better Auth has started; the API
     * waits for it before it serves any request. Better Auth would otherwise store it inside
     * the first request that looks for it, and what it stores once and remembers in memory as
     * stored must never be part of a whole request, where a failure would undo it and leave the
     * memory wrong.
     */
    started: async (): Promise<void> => {
      await auth.$context;
      const stored = await db
        .select({ id: oauthResources.id })
        .from(oauthResources)
        .where(eq(oauthResources.identifier, issuedFor));
      if (stored.length === 0) throw new Error('What tokens are issued for is not stored');
    },
    inTurn: whole.inTurn,
  };
}

export type Auth = ReturnType<typeof createAuth>;

export function sessionsOf(auth: Auth): Sessions {
  return {
    carried: (headers) =>
      Promise.resolve(getSessionCookie(fromNodeHeaders(headers), { cookiePrefix }) !== null),
    trusts: async (origin) => (await auth.$context).isTrustedOrigin(origin),
    read: async (headers) => {
      const { headers: answered, response } = await auth.api.getSession({
        headers: fromNodeHeaders(headers),
        returnHeaders: true,
      });
      const user = response?.user;
      return {
        account: user && { id: user.id, name: user.name, email: user.email },
        renewedCookies: answered.getSetCookie(),
      };
    },
    end: async (headers) => {
      const requestHeaders = fromNodeHeaders(headers);
      const signedIn = await auth.api.getSession({
        headers: requestHeaders,
        query: { disableRefresh: true },
      });
      // Deleted by us first: Better Auth's sign-out logs a failed deletion and still answers
      // success, which would leave the session usable with its old cookie.
      if (signedIn) {
        await (await auth.$context).internalAdapter.deleteSession(signedIn.session.token);
      }
      const { headers: answered } = await auth.api.signOut({
        headers: requestHeaders,
        returnHeaders: true,
      });
      return answered.getSetCookie();
    },
  };
}

/**
 * Its application is read from the database: asked for it, Better Auth may read the application's
 * document again, a wait for another server that can fail, to learn what the request it signed
 * already settled.
 */
export function connectionRequestsOf(auth: Auth, db: Database): ConnectionRequests {
  return {
    applicationOf: async (connectionRequest) => {
      const { secret } = await auth.$context;
      if (!(await verifyOAuthQueryParams(connectionRequest, secret))) return undefined;
      const address = new URLSearchParams(connectionRequest).get('client_id') ?? '';
      const [stored] = await db
        .select({ name: oauthClients.name })
        .from(oauthClients)
        .where(eq(oauthClients.clientId, address));
      if (stored === undefined) return undefined;
      return applicationShown(address, stored.name);
    },
  };
}

/**
 * A token is checked against the connector's public address, whatever address the hosting
 * handed the request to the API at: one bound to a key (DPoP) is taken only with the proof of
 * that key for this call, made for that address. A refusal asks for every permission, which is
 * all an assistant asks for when it sends the organizer to connect.
 */
export function connectorAccessOf(auth: Auth, db: Database): ConnectorAccess {
  const connector = `${auth.options.baseURL}${connectorPath}`;
  const asking = { resource: connector, challengeScopes: applicationScopes };
  const refused = (asked: Request, reason: string): Response => {
    const refusal = new APIError('UNAUTHORIZED', {
      message: reason,
      error: 'invalid_token',
      error_description: reason,
    });
    const challenge = createResourceServerChallenge(refusal, connector, {
      challengeScopes: applicationScopes,
      request: asked,
    });
    if (!challenge) throw refusal;
    return Response.json(
      { jsonrpc: '2.0', error: { code: -32000, message: challenge.message }, id: null },
      // The library writes the challenge as plain header names and values.
      { status: challenge.statusCode, headers: challenge.headers as Record<string, string> },
    );
  };
  /**
   * A token is signed and stored nowhere, so checking it reads nothing about its account or its
   * application: it would go on working for the rest of its hour after the account
   * disconnected the application, or was deleted. So each call also looks for what the account
   * allowed that application, there since before the token was issued (`iat`, in seconds): a
   * token from before a disconnection stays refused when the same application is connected
   * again.
   */
  const connected = async (accountId: string, applicationId: string, issuedAt: unknown) => {
    // Stryker disable next-line all: every access token this server signs names the second it
    // was issued; the check only gives it its type.
    if (typeof issuedAt !== 'number') return false;
    const consents = consentsOf(accountId, applicationId, new Date(issuedAt * 1000));
    return (await db.$count(oauthConsents, consents)) > 0;
  };
  return (serve) => async (calling) => {
    const asked = new Request(connector, { method: calling.method, headers: calling.headers });
    try {
      return await requireMcpAuth(
        auth,
        async (_checked, { sub, azp, iat }) =>
          typeof sub === 'string' && typeof azp === 'string' && (await connected(sub, azp, iat))
            ? serve(calling, { accountId: sub, applicationId: azp })
            : refused(asked, 'The application is not connected to the account'),
        asking,
      )(asked);
    } catch (error) {
      // A token that names no key, when more than one key has signed tokens: the library takes
      // it for a failure of the keys, which it is not. Anyone can send one.
      if ((error as { code?: unknown }).code === 'ERR_JWKS_MULTIPLE_MATCHING_KEYS') {
        return refused(asked, 'The token does not name the key that signed it');
      }
      throw error;
    }
  };
}

/**
 * Only `metadataRoute` and `servedRoutes`, by method and exact path, are served: any other
 * request goes on, so it serves none of Better Auth's other routes, nor one an upgrade adds.
 *
 * Better Auth routes no `HEAD`, so it is asked the `GET` the `HEAD` stands for and counted with
 * it; Node sends no body to a `HEAD`, whatever the answer carries.
 */
export function authorizationServerOf(auth: Auth): RequestHandler {
  const privacyPage = `${auth.options.baseURL}/privacy`;
  const betterAuth = toNodeHandler((asked: Request) =>
    auth.handler(asked.method === 'HEAD' ? new Request(asked, { method: 'GET' }) : asked),
  );
  const routeOf = ({ method, path }: { method: string; path: string }) =>
    `${method === 'HEAD' ? 'GET' : method} ${path}`;
  return Router().use(
    (request, _response, next) => {
      const route = routeOf(request);
      next(route === metadataRoute || servedRoutes.has(route) ? undefined : 'router');
    },
    requestLimit({ limit: requestsPerMinute, windowMs: 60_000 }),
    async (request, response) => {
      if (routeOf(request) !== metadataRoute) {
        await betterAuth(request, response);
        return;
      }
      const described = await auth.api.getOAuthServerConfig();
      response.json({
        ...Object.fromEntries(Object.entries(described).filter(([key]) => announced.has(key))),
        token_endpoint_auth_methods_supported: identifiedBy,
        revocation_endpoint_auth_methods_supported: identifiedBy,
        op_policy_uri: privacyPage,
        op_tos_uri: privacyPage,
      });
    },
  );
}

/**
 * Per client address, counted together over the served routes. An assistant calls the token
 * route from its own servers, so the organizers who use one assistant share its addresses'
 * counts.
 */
const requestsPerMinute = 60;

/** The path of the server's address goes after the well-known one (RFC 8414). */
const metadataRoute = `GET /.well-known/oauth-authorization-server${basePath}`;

/**
 * What the server's metadata takes of Better Auth's, by name. Left out: what qando does not do
 * (an address to introspect tokens, which Better Auth always announces; a logout an application
 * is told of) and whatever an upgrade adds, until it is looked at. DPoP is announced: the token
 * route binds the tokens to the key of an application that proves one.
 */
const announced = new Set([
  'issuer',
  'authorization_endpoint',
  'token_endpoint',
  'jwks_uri',
  'revocation_endpoint',
  'scopes_supported',
  'response_types_supported',
  'response_modes_supported',
  'grant_types_supported',
  'code_challenge_methods_supported',
  'authorization_response_iss_parameter_supported',
  'client_id_metadata_document_supported',
  'token_endpoint_auth_signing_alg_values_supported',
  'revocation_endpoint_auth_signing_alg_values_supported',
  'dpop_signing_alg_values_supported',
]);

/**
 * By its address alone (`none`, an assistant's public application) or with a proof signed by a
 * key its document names. An application is only one that publishes a document, which may not
 * hold a shared secret: Better Auth's lists name two ways with one, and leave out `none` for
 * handing a token back, which its route takes.
 */
const identifiedBy = ['none', 'private_key_jwt'];

const servedRoutes = new Set([
  `GET ${basePath}/oauth2/authorize`,
  `POST ${basePath}/oauth2/consent`,
  `POST ${tokenPath}`,
  `POST ${handBackPath}`,
  `GET ${basePath}/jwks`,
  // The connector's metadata, where an application looks for it: with the connector's path
  // after the well-known one, or without it.
  'GET /.well-known/oauth-protected-resource',
  `GET /.well-known/oauth-protected-resource${connectorPath}`,
]);

export interface EmailCodeDependencies {
  readonly sendEmail: SendEmail;
  readonly log: (entry: AuthLogEntry) => void;
}

export interface EmailCodes {
  readonly signInCodes: SignInCodes;
  readonly accountDeletion: AccountDeletion;
  readonly voterCodes: VoterCodes;
}

/** Whose code it is, by the type and the "email" Better Auth is given: each has one good code. */
interface CodeHolder {
  readonly type: 'sign-in' | 'email-verification';
  readonly email: string;
}

const signingIn = (email: string): CodeHolder => ({ type: 'sign-in', email });

/** Of another type than signing in's, which the sign-in never looks for. */
const voting = (voter: string): CodeHolder => ({ type: 'email-verification', email: voter });

export function emailCodesOf(auth: Auth, { sendEmail, log }: EmailCodeDependencies): EmailCodes {
  const inTurn = <T>(holder: CodeHolder, steps: (queries: Queries) => Promise<T>) =>
    auth.inTurn(storedCodeOf(holder), steps);

  const deliver = async (
    holder: CodeHolder,
    email: string,
    write: (data: SignInCodeEmailData) => EmailContent,
    failure: AuthLogEntry['message'] = 'Sign-in code not delivered',
  ): Promise<CodeDelivery> => {
    const { internalAdapter } = await auth.$context;
    const stored = storedCodeOf(holder);
    const store = async (code: { readonly value: string; readonly expiresAt: Date } | null) => {
      await internalAdapter.deleteVerificationByIdentifier(stored);
      if (code) {
        await internalAdapter.createVerificationValue({
          identifier: stored,
          value: code.value,
          expiresAt: code.expiresAt,
        });
      }
    };

    // Better Auth can only create a code by storing it, beside the older ones, and reads the
    // one stored latest, to the millisecond. So the new code is created alone, set aside as
    // stored, and the last delivered one put back while the email is on its way: tries are
    // checked against the code the person holds, and a failed delivery has nothing to undo.
    // Each swap of the stored code is one transaction, in its holder's turn: a database failure
    // midway leaves the code that was stored, and two sends of one email (a slow one may still
    // be on its way when the next is granted, or each sent to another process while a
    // deployment switches over) never mix their steps, nor with a try of the code, which takes
    // its turn too. The email is delivered between two swaps, so no turn and no connection is
    // held while it is on its way.
    const { code, created } = await inTurn(holder, async () => {
      const lastDelivered = await internalAdapter.findVerificationValue(stored);
      await internalAdapter.deleteVerificationByIdentifier(stored);
      const code = await auth.api.createVerificationOTP({ body: holder });
      const created = await internalAdapter.findVerificationValue(stored);
      if (!created) throw new Error('The code just created is not stored');
      await store(lastDelivered);
      return { code, created };
    });

    const account = await internalAdapter.findUserByEmail(email);
    const content = write({ code, name: account?.user.name, siteUrl: auth.options.baseURL });
    try {
      await sendEmail({ to: email, ...content });
    } catch (error) {
      log({ level: 'error', message: failure, ...describeError(error) });
      return 'not-delivered';
    }
    await inTurn(holder, () => store(created));
    return 'sent';
  };

  /**
   * Why a code was not taken is answered from inside the email's turn: a refusal thrown out of
   * it would undo the wrong try it counted.
   */
  const tryCode = <T>(
    email: string,
    attempt: (queries: Queries) => Promise<T>,
  ): Promise<T | CodeRefusal> =>
    inTurn(signingIn(email), async (queries) => {
      try {
        return await attempt(queries);
      } catch (error) {
        if (!isAPIError(error)) throw error;
        switch (error.body?.code) {
          case 'INVALID_OTP':
            return triesLeft(auth, signingIn(email));
          case 'OTP_EXPIRED':
            return { status: 'expired' } as const;
          case 'TOO_MANY_ATTEMPTS':
            return { status: 'too-many-attempts' } as const;
          default:
            throw error;
        }
      }
    });

  const emailOf = async (accountId: string) =>
    (await (await auth.$context).internalAdapter.findUserById(accountId))?.email;

  return {
    signInCodes: {
      send: (email) => deliver(signingIn(email), email, signInCodeEmail),
      signIn: async (email, code, connectionRequest) => {
        // Where to go on is known before the code is tried: nothing is left to fail once the
        // code is used up and the session open.
        const continueTo =
          connectionRequest === undefined ? undefined : await continuing(auth, connectionRequest);
        const outcome = await tryCode(email, async (queries) => {
          // An account that is leaving this email for another is waited for, and not found then.
          await queries
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, email))
            .for('no key update');
          const { headers } = await auth.api.signInEmailOTP({
            body: { email, otp: code },
            returnHeaders: true,
          });
          return { status: 'signed-in', cookies: headers.getSetCookie() } as const;
        });
        if (outcome.status !== 'signed-in' || continueTo === undefined) return outcome;
        return { ...outcome, continueTo };
      },
    },
    accountDeletion: {
      sendCode: async (accountId) => {
        const email = await emailOf(accountId);
        if (email === undefined) throw new Error('The account to send a deletion code to is gone');
        return deliver(signingIn(email), email, deletionCodeEmail);
      },
      delete: async (accountId, code) => {
        const email = await emailOf(accountId);
        if (email === undefined) return { status: 'expired' };
        return tryCode(email, async (queries) => {
          // Looked for again, and held: another account may have taken its place, events included,
          // since its email was read (`moveAccountTo`).
          const held = await queries
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, accountId))
            .for('update');
          if (held.length === 0) return { status: 'expired' } as const;
          // Checks the code and counts a wrong try, leaving it stored: the deletion uses it up,
          // in the same turn and transaction.
          await auth.api.checkVerificationOTP({ body: { email, type: 'sign-in', otp: code } });
          const events = await deleteAccount(queries, accountId, storedCodeOf(signingIn(email)));
          return { status: 'deleted', events } as const;
        });
      },
    },
    voterCodes: {
      send: (voter, email) =>
        deliver(voting(voter), email, voterCodeEmail, 'Voter’s code not delivered'),
      redeem: (voter, work) =>
        inTurn(voting(voter), (queries) =>
          work(ballotIn(queries), (code) => useUp(auth, voting(voter), code)),
        ),
    },
  };
}

/**
 * Tries a voter's code as Better Auth would: its own ways take an email address, not a voter. The
 * hash it stores is the code's SHA-256 in base64url. Only in the holder's turn, or a try at the
 * same time would not count.
 */
async function useUp(
  auth: Auth,
  holder: CodeHolder,
  code: string,
): Promise<CodeRefusal | undefined> {
  const { internalAdapter } = await auth.$context;
  const identifier = storedCodeOf(holder);
  const before = await triesLeft(auth, holder);
  if (before.status !== 'wrong-code') return before;
  const stored = await internalAdapter.findVerificationValue(identifier);
  const [hash = '', tries] = stored?.value.split(':') ?? [];
  const given = createHash('sha256').update(code).digest('base64url');
  if (given.length === hash.length && timingSafeEqual(Buffer.from(given), Buffer.from(hash))) {
    await internalAdapter.deleteVerificationByIdentifier(identifier);
    return undefined;
  }
  await internalAdapter.updateVerificationByIdentifier(identifier, {
    value: `${hash}:${Number(tries) + 1}`,
  });
  return triesLeft(auth, holder);
}

/**
 * Better Auth's own way to go on, inside the sign-in, is not taken: going on may read the
 * application's document again, a wait for another server, which the turn the code is tried in
 * never makes.
 */
async function continuing(auth: Auth, connectionRequest: string): Promise<string> {
  const { secret } = await auth.$context;
  return (await verifyOAuthQueryParams(connectionRequest, secret))
    ? `${connectPath}?${askedAgain(connectionRequest)}`
    : consentPage;
}

export function googleSignInOf(
  auth: Auth,
  { log }: Pick<EmailCodeDependencies, 'log'>,
): GoogleSignIn {
  /**
   * Better Auth answers with one of these two, and the page to go to as `to`, or with neither
   * when it does not know the sign-in or the database fails. Never served: they tell how it ended
   * apart from any page asked for.
   */
  const signedInAddress = `${basePath}/signed-in`;
  const notSignedInAddress = `${basePath}/not-signed-in`;
  const goingTo = (address: string, to: string) =>
    `${address}?${new URLSearchParams({ to }).toString()}`;
  const unknownSignIn = `/sign-in#${googleSignInFailed}`;

  const finish = async (query: string, headers: Headers): Promise<GoogleReturn> => {
    const { baseURL } = auth.options;
    const answer = await auth.handler(
      new Request(`${baseURL}${googleReturnPath}?${query}`, { headers }),
    );
    const cookies = answer.headers.getSetCookie();
    const { pathname, searchParams } = new URL(answer.headers.get('location') ?? '', baseURL);
    const to = searchParams.get('to');
    if (pathname === signedInAddress && to !== null) return { signedIn: true, goTo: to, cookies };
    if (pathname !== notSignedInAddress || to === null) {
      return { signedIn: false, goTo: unknownSignIn, cookies };
    }
    switch (searchParams.get('error')) {
      case 'access_denied':
        return { signedIn: false, goTo: to, cookies };
      case 'unable_to_get_user_info':
        return { signedIn: false, goTo: `${to}#${googleEmailNotVouched}`, cookies };
      default:
        return { signedIn: false, goTo: `${to}#${googleSignInFailed}`, cookies };
    }
  };

  return {
    start: async ({ from, returnTo, connectionRequest }) => {
      const { headers, response } = await auth.api.signInSocial({
        body: {
          provider: googleProvider,
          callbackURL: goingTo(
            signedInAddress,
            connectionRequest === undefined ? returnTo : await continuing(auth, connectionRequest),
          ),
          errorCallbackURL: goingTo(notSignedInAddress, from.replace(/#.*$/s, '')),
        },
        returnHeaders: true,
      });
      if (response.url === undefined) throw new Error('Better Auth gave no address at Google');
      return { continueTo: response.url, cookies: headers.getSetCookie() };
    },
    finish: async (query, headers) => {
      try {
        return await finish(query, fromNodeHeaders(headers));
      } catch (error) {
        log({ level: 'error', message: 'Authentication problem', ...describeError(error) });
        return { signedIn: false, goTo: unknownSignIn, cookies: [] };
      }
    },
  };
}

/**
 * Where Better Auth stores a holder's code, as `<hash>:<wrong tries>`. Its storage is not a public
 * interface: `triesLeft` throws on another shape rather than tell a wrong count, and the
 * integration tests catch any other change of an upgrade.
 */
const storedCodeOf = ({ type, email }: CodeHolder) => `${type}-otp-${email}`;

/**
 * How the holder's code stands: `wrong-code`, with the tries left, is one that can still be tried.
 */
async function triesLeft(auth: Auth, holder: CodeHolder): Promise<CodeRefusal> {
  const { internalAdapter } = await auth.$context;
  const stored = await internalAdapter.findVerificationValue(storedCodeOf(holder));
  // The system's clock, never the API's injectable one: Better Auth wrote this expiry from the
  // system's clock and checks it against it, and this must answer as the library would.
  if (!stored || stored.expiresAt.getTime() <= Date.now()) return { status: 'expired' };
  const tries = /^[^:]+:(\d+)$/.exec(stored.value)?.[1];
  if (tries === undefined) throw new Error('A stored sign-in code has an unknown format');
  const left = allowedAttempts - Number(tries);
  return left > 0 ? { status: 'wrong-code', attemptsLeft: left } : { status: 'too-many-attempts' };
}
