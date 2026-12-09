import { sessionEndpoint, type SignedInAccount } from '@qando/contracts';
import { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { routePath } from '../../http/route-path.js';
import type { Sessions } from '../../http/session.js';
import { markSignedIn, unmarkSignedIn } from './signed-in-mark.js';

export function sessionRouter(sessions: Sessions): Router {
  const router = Router();
  router.get(
    routePath(sessionEndpoint),
    noStore,
    async (request, response: Response<SignedInAccount | null>) => {
      // Every page asks: a visitor without the cookie costs no database work.
      if (!(await sessions.carried(request.headers))) {
        unmarkSignedIn(response);
        response.status(200).json(null);
        return;
      }
      const { account, renewedCookies } = await sessions.read(request.headers);
      // Appending none sends no header.
      response.append('Set-Cookie', [...renewedCookies]);
      if (account) markSignedIn(response);
      else unmarkSignedIn(response);
      response.status(200).json(account ? { name: account.name, email: account.email } : null);
    },
  );
  return router;
}
