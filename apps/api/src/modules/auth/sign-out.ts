import { signOutEndpoint, type SignedOut } from '@qando/contracts';
import { Router, type Response } from 'express';
import { routePath } from '../../http/route-path.js';
import { sessionOriginCheck, type Sessions } from '../../http/session.js';

export function signOutRouter(sessions: Sessions): Router {
  const router = Router();
  router.post(
    routePath(signOutEndpoint),
    sessionOriginCheck(sessions),
    async (request, response: Response<SignedOut>) => {
      // A session that could not be deleted (`500`) keeps its cookie, so the page can retry.
      const cleared = await sessions.end(request.headers);
      response.set('Cache-Control', 'no-store');
      response.append('Set-Cookie', [...cleared]);
      response.status(200).json({ signedOut: true });
    },
  );
  return router;
}
