import { Injector, inject } from '@angular/core';
import { type CanActivateFn, RedirectCommand, Router } from '@angular/router';
import { Session } from '../../core/auth/session';

/**
 * For the management link, `/manage/:eventId#t=<token>`: takes its token and opens the page again
 * without it, replacing the entry in the history, so neither the address bar nor going back shows
 * it. Without a token the page opens as it is: the browser may hold one from before.
 */
export const openManagementLink: CanActivateFn = async ({ params, fragment }) => {
  const token = new URLSearchParams(fragment ?? '').get('t');
  if (token === null) return true;
  const injector = inject(Injector);
  const session = inject(Session);
  const signOuts = session.signOuts();
  const page = inject(Router).createUrlTree(['/manage', String(params['eventId'])]);
  // Not imported at the top: `EventManagement` and the contract it reads load with the page, not
  // with the app.
  const { EventManagement } = await import('./event-management');
  // Kept once the person has signed out, it would stay in the browser.
  if (session.signOuts() === signOuts) {
    injector.get(EventManagement).claim(String(params['eventId']), token);
  }
  return new RedirectCommand(page, { replaceUrl: true });
};
