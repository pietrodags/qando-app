import type {
  CrossSiteSessionBody,
  ForeignPageBody,
  unauthenticatedSchema,
} from '@qando/contracts';
import type { Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';

/** From a session's last use, which renews it at most once a day. */
export const sessionDays = 90;

export interface SessionAccount {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export interface SessionRead {
  readonly account: SessionAccount | undefined;
  /** `Set-Cookie` values to send back: the session's cookie renewed with a later expiry. */
  readonly renewedCookies: readonly string[];
}

/** Port to the organizers' sign-in sessions (Better Auth's, in `modules/auth`). */
export interface Sessions {
  /** Whether the request carries a session cookie at all, valid or not; costs no database work. */
  carried(headers: Request['headers']): Promise<boolean>;
  /** Whether a page of this origin is one of qando's own. */
  trusts(origin: string): Promise<boolean>;
  read(headers: Request['headers']): Promise<SessionRead>;
  /**
   * Deletes the request's session on the server, then answers the `Set-Cookie` values that clear
   * its cookies. Rejects when the session could not be deleted, so the browser keeps its cookie
   * and can retry; without a session it only clears the cookies.
   */
  end(headers: Request['headers']): Promise<readonly string[]>;
}

const readOnly = new Set(['GET', 'HEAD', 'OPTIONS']);

const accounts = new WeakMap<Request, SessionAccount | undefined>();

/**
 * `SameSite=Lax` keeps the session cookie from other sites' changes, not from a page of the same
 * site on another origin (another subdomain, another port on localhost): only the `Origin` tells
 * qando's pages apart (CSRF). A change that carries the cookie is refused, before the session is
 * read, unless it comes from one of them.
 */
export function sessionOriginCheck(sessions: Sessions): RequestHandler {
  return async (request, response: Response<CrossSiteSessionBody>, next) => {
    const origin = request.headers.origin;
    if (
      !readOnly.has(request.method) &&
      (await sessions.carried(request.headers)) &&
      !(origin !== undefined && (await sessions.trusts(origin)))
    ) {
      response.set('Cache-Control', 'no-store');
      response.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'The session cannot be used from this origin',
          details: [],
        },
      });
      return;
    }
    next();
  };
}

/**
 * For a route that servers call, with a token of their own in each request. Only a browser's page
 * says its `Origin`, so a request without one is a server's and passes.
 */
export function noForeignPages(sessions: Sessions): RequestHandler {
  return async (request, response: Response<ForeignPageBody>, next) => {
    const origin = request.headers.origin;
    if (origin !== undefined && !(await sessions.trusts(origin))) {
      response.set('Cache-Control', 'no-store');
      response.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'A page of another site cannot send this request',
          details: [],
        },
      });
      return;
    }
    next();
  };
}

/**
 * For the routes that sign a browser in, where another site could sign the person into an account
 * of its own (login CSRF) or have codes sent from their browser, and for the ones only qando's
 * pages have a use for, so no other site spends them from a visitor's address. A request without
 * `Origin` is refused too: browsers send it with every POST, so qando's own pages always pass.
 */
export function ownPagesOnly(sessions: Sessions): RequestHandler {
  return async (request, response: Response<ForeignPageBody>, next) => {
    const origin = request.headers.origin;
    if (origin === undefined || !(await sessions.trusts(origin))) {
      response.set('Cache-Control', 'no-store');
      response.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Only qando’s pages can send this request',
          details: [],
        },
      });
      return;
    }
    next();
  };
}

export function sessionReader(sessions: Sessions): RequestHandler[] {
  const read: RequestHandler = async (request, response, next) => {
    if (!(await sessions.carried(request.headers))) {
      next();
      return;
    }
    const { account, renewedCookies } = await sessions.read(request.headers);
    // Appending none sends no header.
    response.append('Set-Cookie', [...renewedCookies]);
    accounts.set(request, account);
    next();
  };
  return [sessionOriginCheck(sessions), read];
}

/** The ID of the account the request is signed in as, once `sessionReader` has read it. */
export function signedInAccount(request: Request): string | undefined {
  return accounts.get(request)?.id;
}

export function signedInEmail(request: Request): string | undefined {
  return accounts.get(request)?.email;
}

type UnauthenticatedBody = z.infer<typeof unauthenticatedSchema>;

/** The route then reads its account with `signedInAccountId` or `signedInAccountEmail`. */
export function signedInOnly(sessions: Sessions): RequestHandler[] {
  const refuseWithoutSession: RequestHandler = (
    request,
    response: Response<UnauthenticatedBody>,
    next,
  ) => {
    if (accounts.get(request) !== undefined) {
      next();
      return;
    }
    response.status(401).json({
      error: { code: 'UNAUTHENTICATED', message: 'This request needs a session', details: [] },
    });
  };
  return [...sessionReader(sessions), refuseWithoutSession];
}

/**
 * Throws on a route that does not mount `signedInOnly`, rather than let the request act as
 * nobody.
 */
export function signedInAccountId(request: Request): string {
  return accountOf(request).id;
}

/** Throws as `signedInAccountId` does. */
export function signedInAccountEmail(request: Request): string {
  return accountOf(request).email;
}

function accountOf(request: Request): SessionAccount {
  const account = accounts.get(request);
  if (account === undefined) throw new Error('The route reads an account without signedInOnly');
  return account;
}
