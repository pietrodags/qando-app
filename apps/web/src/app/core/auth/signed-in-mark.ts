import { inject } from '@angular/core';
import { type CanMatchFn, Router } from '@angular/router';
import { signedInMark } from '@qando/contracts';
import { newCapabilityToken } from '../api/capability-token';

const WEEK_SECONDS = 7 * 24 * 60 * 60;

/**
 * A route for browsers that are not signed in, as far as the mark the server leaves beside the
 * session's cookie says: known at once, where asking the API (`Session`) takes a while. The page
 * that shows stays, or a link to a part of it would leave it once the browser is signed in
 * elsewhere.
 */
export const unmarkedOnly: CanMatchFn = (route) =>
  inject(Router).routerState.snapshot.root.firstChild?.routeConfig === route || !markedSignedIn();

export function markedSignedIn(): boolean {
  return currentSignIn() !== null;
}

/**
 * The mark of the sign-in this browser is in, another one each time somebody signs in or asks to
 * sign out; null without one. Known in every tab at once, before `Session` hears of either.
 */
export function currentSignIn(): string | null {
  const name = `${signedInMark}=`;
  const cookie = document.cookie.split('; ').find((candidate) => candidate.startsWith(name));
  return cookie?.slice(name.length) ?? null;
}

/** For a browser that knows its session ended by other means than the server's sign-out. */
export function removeSignedInMark(): void {
  document.cookie = `${signedInMark}=; path=/; max-age=0`;
}

/**
 * As if somebody else had signed in, for what was sent before: the browser stays marked, as it may
 * still be signed in, and the server's next answer about the session renews the new mark.
 */
export function changeSignedInMark(): void {
  if (!markedSignedIn()) return;
  document.cookie = `${signedInMark}=${newCapabilityToken()}; path=/; max-age=${WEEK_SECONDS}`;
}
