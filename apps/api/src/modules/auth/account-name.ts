import {
  changeNameEndpoint,
  type NameRejectedBody,
  type SignedInAccount,
} from '@qando/contracts/auth';
import { organizerNameProblem } from '@qando/domain';
import express, { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccountId, signedInOnly, type Sessions } from '../../http/session.js';

export interface AccountNames {
  /**
   * With `ifStill`, only while the account has that email and that name, checked and changed in one
   * step. Answers the account as it is left, changed or not.
   */
  change(accountId: string, name: string, ifStill?: SignedInAccount): Promise<SignedInAccount>;
}

/** Two names and an email: one character as people see it can take dozens of bytes. */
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
      const { name, ifStill } = read.body;
      response
        .status(200)
        .json(await accountNames.change(signedInAccountId(request), name.trim(), ifStill));
    },
  );
  return router;
}
