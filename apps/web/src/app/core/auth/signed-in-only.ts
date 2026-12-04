import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { Session } from './session';
import { signInFrom } from './sign-in-return';

export const signedInOnly: CanActivateFn = async (_route, { url }) => {
  const router = inject(Router);
  const signedIn = await inject(Session).signedIn();
  return signedIn || router.createUrlTree(['/sign-in'], { queryParams: signInFrom(url) });
};
