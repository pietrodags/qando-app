import type { CanMatchFn } from '@angular/router';
import { signedInMark } from '@qando/contracts';

/**
 * A route for browsers that are not signed in, as far as the mark the server leaves beside the
 * session's cookie says: known at once, where asking the API (`Session`) takes a while.
 */
export const unmarkedOnly: CanMatchFn = () =>
  !document.cookie.split('; ').some((cookie) => cookie.startsWith(`${signedInMark}=`));
