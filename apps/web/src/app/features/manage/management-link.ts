import { inject } from '@angular/core';
import { type CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { ManagementTokens } from '../../core/auth/management-tokens';

/**
 * For the management link, `/manage/:eventId#t=<token>`: takes its token and opens the page again
 * without it, replacing the entry in the history, so neither the address bar nor going back shows
 * it. Without a token the page opens as it is: the browser may hold one from before.
 */
export const openManagementLink: CanActivateFn = ({ params, fragment }) => {
  const token = new URLSearchParams(fragment ?? '').get('t');
  if (token === null) return true;
  const eventId = String(params['eventId']);
  // At once, not when the page has been downloaded: a sign-out meanwhile, in any tab, then finds
  // it kept and takes it away.
  inject(ManagementTokens).claim(eventId, token);
  const page = inject(Router).createUrlTree(['/manage', eventId]);
  return new RedirectCommand(page, { replaceUrl: true });
};
