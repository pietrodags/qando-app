import type { ValidationFailedBody } from '@qando/contracts';
import {
  deleteVoterListEndpoint,
  saveVoterListEndpoint,
  voterListsEndpoint,
  type VoterList,
  type VoterListConflictBody,
  type VoterListDeleted,
  type VoterListRejectedBody,
} from '@qando/contracts/voter-lists';
import { sortedByName, validateVoterList } from '@qando/domain';
import express, { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccountId, signedInOnly, type Sessions } from '../../http/session.js';

/** Port to the lists of who votes that each account keeps; it answers them in no order. */
export interface VoterLists {
  of(accountId: string): Promise<readonly VoterList[]>;
  /**
   * Puts the whole list in place of the one with its ID, or keeps it as a new one; the same list
   * sent again changes nothing. Nothing is saved unless it answers `saved`.
   */
  save(accountId: string, list: VoterList): Promise<'saved' | 'too-many' | 'of-another-account'>;
  /** Nothing changes when the account has no such list. */
  delete(accountId: string, listId: string): Promise<void>;
}

/** The longest list takes some 40 kB in an alphabet of four bytes a letter. */
const bodyLimit = '64kb';

export function voterListsRouter(voterLists: VoterLists, sessions: Sessions): Router {
  const router = Router();
  router.get(
    routePath(voterListsEndpoint),
    noStore,
    ...signedInOnly(sessions),
    async (request, response: Response<VoterList[]>) => {
      const lists = await voterLists.of(signedInAccountId(request));
      response.status(200).json(sortedByName(lists).map(shown));
    },
  );
  router.put(
    routePath(saveVoterListEndpoint),
    noStore,
    ...signedInOnly(sessions),
    express.json({ limit: bodyLimit }),
    async (
      request,
      response: Response<VoterList | VoterListRejectedBody | VoterListConflictBody>,
    ) => {
      const read = readRequest(saveVoterListEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const validation = validateVoterList(read.body);
      if (validation.status === 'invalid') {
        response.status(400).json({
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The list was rejected',
            details: [...validation.problems],
          },
        });
        return;
      }
      const { name, people } = validation.list;
      const list: VoterList = { id: read.params.id, name, people: [...people] };
      const saved = await voterLists.save(signedInAccountId(request), list);
      if (saved !== 'saved') {
        response.status(409).json(conflictOf(saved));
        return;
      }
      response.status(200).json(shown(list));
    },
  );
  router.delete(
    routePath(deleteVoterListEndpoint),
    noStore,
    ...signedInOnly(sessions),
    async (request, response: Response<VoterListDeleted | ValidationFailedBody>) => {
      const read = readRequest(deleteVoterListEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      await voterLists.delete(signedInAccountId(request), read.params.id);
      response.status(200).json({ deleted: true });
    },
  );
  return router;
}

function shown({ id, name, people }: VoterList): VoterList {
  return { id, name, people: sortedByName(people) };
}

function conflictOf(refused: 'too-many' | 'of-another-account'): VoterListConflictBody {
  return refused === 'too-many'
    ? {
        error: {
          code: 'TOO_MANY_LISTS',
          message: 'The account keeps as many lists as it can',
          details: [],
        },
      }
    : {
        error: {
          code: 'LIST_OF_ANOTHER_ACCOUNT',
          message: 'The list belongs to another account',
          details: [],
        },
      };
}
