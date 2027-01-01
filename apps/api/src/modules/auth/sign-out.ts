import { signOutEndpoint, type SignedOut } from '@qando/contracts/auth';
import { Router, type Response } from 'express';
import { routePath } from '../../http/route-path.js';
import { sessionOriginCheck, type Sessions } from '../../http/session.js';
import { unmarkSignedIn } from './signed-in-mark.js';

export function signOutRouter(sessions: Sessions): Router {
  const router = Router();
  router.post(
    routePath(signOutEndpoint),
    sessionOriginCheck(sessions),
    async (request, response: Response<SignedOut>) => {
      const cleared = await sessions.end(request.headers);
      response.set('Cache-Control', 'no-store');
      response.append('Set-Cookie', [...cleared]);
      unmarkSignedIn(response);
      response.status(200).json({ signedOut: true });
    },
  );
  return router;
}
