import { DefaultUrlSerializer, type Params } from '@angular/router';
import { ownPathSchema } from '@qando/contracts/auth';

const DEFAULT_TARGET = '/my-events';

const SIGN_IN_PATH = '/sign-in';

/**
 * The query of a link to the sign-in page from the page at `url` (path and query), so that signing
 * in comes back to it. From the sign-in page, its own query whole: what it was already asked, a
 * page to come back to or an application's request to connect.
 */
export function signInFrom(url: string): Params {
  const { pathname } = new URL(url, 'http://qando');
  if (isStart(pathname)) return {};
  return pathname === SIGN_IN_PATH
    ? new DefaultUrlSerializer().parse(url).queryParams
    : { returnTo: url };
}

/** `returnTo` comes from the sign-in page's address: one of another site is never followed. */
export function returnTarget(returnTo: string | undefined): string {
  const target = ownPathSchema.safeParse(returnTo);
  if (!target.success) return DEFAULT_TARGET;
  const { pathname } = new URL(target.data, 'http://qando');
  return isStart(pathname) || pathname === SIGN_IN_PATH ? DEFAULT_TARGET : target.data;
}

function isStart(pathname: string): boolean {
  return pathname === '/' || pathname === '/new';
}
