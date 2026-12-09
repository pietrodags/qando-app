import { signedInMark } from '@qando/contracts';
import type { CookieOptions, Response } from 'express';

/** From a session's last use, which renews it at most once a day. */
export const sessionDays = 90;

export function markSignedIn(response: Response): void {
  response.cookie(signedInMark, '1', {
    ...options(response),
    maxAge: sessionDays * 24 * 60 * 60 * 1000,
  });
}

export function unmarkSignedIn(response: Response): void {
  response.clearCookie(signedInMark, options(response));
}

function options({ req }: Response): CookieOptions {
  return { sameSite: 'lax', secure: req.secure };
}
