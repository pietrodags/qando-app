import { signedInMark } from '@qando/contracts/auth';
import type { CookieOptions, Response } from 'express';
import { newCapabilityToken } from '../../capability-token.js';
import { sessionDays } from '../../http/session.js';

/** For a sign-in alone: the pages tell one from another by its mark. */
export function markSignedIn(response: Response): void {
  setMark(response, newCapabilityToken());
}

/** For a session still open: its mark lasts as long again, and is the one of its sign-in. */
export function keepSignedInMark(response: Response): void {
  setMark(response, markIn(response.req.headers.cookie) ?? newCapabilityToken());
}

export function unmarkSignedIn(response: Response): void {
  response.clearCookie(signedInMark, options(response));
}

function setMark(response: Response, mark: string): void {
  response.cookie(signedInMark, mark, {
    ...options(response),
    maxAge: sessionDays * 24 * 60 * 60 * 1000,
  });
}

function markIn(cookies: string | undefined): string | undefined {
  const name = `${signedInMark}=`;
  const mark = cookies
    ?.split('; ')
    .find((cookie) => cookie.startsWith(name))
    ?.slice(name.length);
  return mark !== undefined && /^[\w-]+$/.test(mark) ? mark : undefined;
}

function options({ req }: Response): CookieOptions {
  return { sameSite: 'lax', secure: req.secure };
}
