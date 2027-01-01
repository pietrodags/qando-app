import { type ValidationFailedBody } from '@qando/contracts';
import {
  googleSignInEndpoint,
  type GoogleSignInBody,
  type GoogleSignInStarted,
} from '@qando/contracts/auth';
import express, { Router, type Response } from 'express';
import type { IncomingHttpHeaders } from 'node:http';
import { noStore } from '../../http/no-store.js';
import { requestLimit } from '../../http/rate-limit.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { ownPagesOnly, type Sessions } from '../../http/session.js';
import { markSignedIn } from './signed-in-mark.js';

export interface GoogleReturn {
  readonly signedIn: boolean;
  /** A path of qando's own site. */
  readonly goTo: string;
  readonly cookies: readonly string[];
}

/** Port to signing in with Google (Better Auth's, in `auth.ts`). */
export interface GoogleSignIn {
  /** `cookies` tie the sign-in to this browser: no other can end it. */
  start(
    asked: GoogleSignInBody,
  ): Promise<{ readonly continueTo: string; readonly cookies: readonly string[] }>;
  /**
   * `query` is what Google sent the browser back with. Never rejects: a sign-in that fails is a
   * page to go to, with a fragment that says why (`googleSignInFailed`, `googleEmailNotVouched`);
   * one given up at Google, the page without it.
   */
  finish(query: string, headers: IncomingHttpHeaders): Promise<GoogleReturn>;
}

/** Registered at Google: an address it does not know is refused there. */
export const googleReturnPath = '/api/auth/callback/google';

/** Room for an office that shares an address; each start stores a row. */
const startsPerAddressPerHour = 60;
const returnsPerAddressPerMinute = 60;

/**
 * A request to connect, up to some 17 KB, comes twice: on its own and in the address of the page it
 * opened.
 */
const bodyLimit = '64kb';

export function googleSignInRouter(google: GoogleSignIn, sessions: Sessions): Router {
  const router = Router();
  router.post(
    routePath(googleSignInEndpoint),
    noStore,
    ownPagesOnly(sessions),
    requestLimit({ limit: startsPerAddressPerHour, windowMs: 60 * 60_000 }),
    express.json({ limit: bodyLimit }),
    async (request, response: Response<GoogleSignInStarted | ValidationFailedBody>) => {
      const read = readRequest(googleSignInEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const { continueTo, cookies } = await google.start(read.body);
      response.append('Set-Cookie', [...cookies]);
      response.status(200).json({ continueTo });
    },
  );
  router.get(
    googleReturnPath,
    noStore,
    requestLimit({ limit: returnsPerAddressPerMinute, windowMs: 60_000 }),
    async (request, response) => {
      const { search } = new URL(request.originalUrl, 'http://qando');
      const { signedIn, goTo, cookies } = await google.finish(search.slice(1), request.headers);
      response.append('Set-Cookie', [...cookies]);
      if (signedIn) markSignedIn(response);
      response.redirect(goTo);
    },
  );
  return router;
}
