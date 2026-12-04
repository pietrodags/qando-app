import { Injector, inject } from '@angular/core';
import { Router, type RedirectFunction } from '@angular/router';

/**
 * A redirect, so that the token of `/vote/:id/my-vote#t=<token>` stays out of the address bar and
 * the history.
 */
export const openMyVoteLink: RedirectFunction = async ({ params, fragment }) => {
  const injector = inject(Injector);
  const voting = inject(Router).createUrlTree(['/vote', String(params['eventId'])]);
  // A link without its token was copied in part: an empty one is an unknown link.
  const token = new URLSearchParams(fragment ?? '').get('t') ?? '';
  // Imported here and not at the top: `MyVotes` and the contracts it reads load with the voting
  // page, never with the home page.
  const { MyVotes } = await import('./my-votes');
  injector.get(MyVotes).claim(String(params['eventId']), token);
  return voting;
};
