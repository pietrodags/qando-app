import { inject } from '@angular/core';
import { type CanMatchFn, Router } from '@angular/router';
import { signedInMark } from '@qando/contracts';

/**
 * A route for browsers that are not signed in, as far as the mark the server leaves beside the
 * session's cookie says: known at once, where asking the API (`Session`) takes a while. The page
 * that shows stays, or a link to a part of it would leave it once the browser is signed in
 * elsewhere.
 */
export const unmarkedOnly: CanMatchFn = (route) =>
  inject(Router).routerState.snapshot.root.firstChild?.routeConfig === route || !markedSignedIn();

/** Whether the server says that this browser is signed in, as far as it knows. */
export function markedSignedIn(): boolean {
  return document.cookie.split('; ').some((cookie) => cookie.startsWith(`${signedInMark}=`));
}

/** For a browser that knows its session ended by other means than the server's sign-out. */
export function removeSignedInMark(): void {
  document.cookie = `${signedInMark}=; path=/; max-age=0`;
}
