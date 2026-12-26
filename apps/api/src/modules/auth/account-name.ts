import { changeNameEndpoint, type NameRejectedBody, type SignedInAccount } from '@qando/contracts';
import { organizerNameProblem } from '@qando/domain';
import express, { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccountId, signedInOnly, type Sessions } from '../../http/session.js';

/** Port to the names of the accounts. */
export interface AccountNames {
  /** Answers the account as it is left. */
  change(accountId: string, name: string): Promise<SignedInAccount>;
}

/** One character as people see it can take dozens of bytes. */
const bodyLimit = '4kb';

export function accountNameRouter(accountNames: AccountNames, sessions: Sessions): Router {
  const router = Router();
  router.patch(
    routePath(changeNameEndpoint),
    noStore,
    ...signedInOnly(sessions),
    express.json({ limit: bodyLimit }),
    async (request, response: Response<SignedInAccount | NameRejectedBody>) => {
      const read = readRequest(changeNameEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const problem = organizerNameProblem(read.body.name);
      if (problem) {
        response.status(400).json({
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The name was rejected',
            details: [problem],
          },
        });
        return;
      }
      const name = read.body.name.trim();
      response.status(200).json(await accountNames.change(signedInAccountId(request), name));
    },
  );
  return router;
}
