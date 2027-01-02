import type { ValidationFailedBody } from '@qando/contracts';
import {
  deleteVoterListEndpoint,
  saveVoterListEndpoint,
  voterListsEndpoint,
  type ListOfAnotherAccountBody,
  type VoterList,
  type VoterListConflictBody,
  type VoterListDeleted,
  type VoterListRejectedBody,
} from '@qando/contracts/voter-lists';
import { compareNames, validateVoterList, type ListedPerson } from '@qando/domain';
import express, { Router, type Response } from 'express';
import { noStore } from '../../http/no-store.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { signedInAccountId, signedInOnly, type Sessions } from '../../http/session.js';

export type ListToSave = Omit<VoterList, 'version'>;

/** Port to the lists of who votes that each account keeps. Their people come unsorted. */
export interface VoterLists {
  /** From the oldest. */
  of(accountId: string): Promise<readonly VoterList[]>;
  /**
   * Puts the whole list in place of the one with its ID, or keeps it as a new one, and answers it
   * as it is kept. `from` is the version the change starts from, none for a new list: `changed`
   * when the list kept is at another one, or gone, unless it already is what is sent, as when the
   * answer to a first try was lost.
   */
  save(
    accountId: string,
    list: ListToSave,
    from?: string,
  ): Promise<
    | { readonly status: 'saved'; readonly list: VoterList }
    | { readonly status: 'of-another-account' | 'changed' | 'too-many' }
  >;
  /** `deleted` too when nobody has such a list. */
  delete(accountId: string, listId: string): Promise<'deleted' | 'of-another-account'>;
}

/**
 * What a change to an event reads of the lists, and adds to them, in its own transaction. A request
 * without an account, as one with the management link alone, keeps none.
 */
export interface SavedLists {
  find(accountId: string | undefined, listId: string): Promise<VoterList | undefined>;
  /**
   * Whoever is not on the list yet joins it, as many as it has room for; nobody when the account
   * keeps no such list. A save under way ends first, and one sent meanwhile finds it `changed`.
   */
  join(
    accountId: string | undefined,
    listId: string,
    people: readonly ListedPerson[],
  ): Promise<void>;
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
      response.status(200).json(sortedByName(lists.map(shown)));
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
      const { list, problems } = validateVoterList(read.body);
      if (problems.length > 0) {
        response.status(400).json({
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The list was rejected',
            details: [...problems],
          },
        });
        return;
      }
      const outcome = await voterLists.save(
        signedInAccountId(request),
        { id: read.params.id, name: list.name, people: [...list.people] },
        read.body.version,
      );
      if (outcome.status !== 'saved') {
        response.status(409).json(conflictOf(outcome.status));
        return;
      }
      response.status(200).json(shown(outcome.list));
    },
  );
  router.delete(
    routePath(deleteVoterListEndpoint),
    noStore,
    ...signedInOnly(sessions),
    async (
      request,
      response: Response<VoterListDeleted | ValidationFailedBody | ListOfAnotherAccountBody>,
    ) => {
      const read = readRequest(deleteVoterListEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const outcome = await voterLists.delete(signedInAccountId(request), read.params.id);
      if (outcome === 'of-another-account') {
        response.status(409).json(ofAnotherAccount());
        return;
      }
      response.status(200).json({ deleted: true });
    },
  );
  return router;
}

function sortedByName<T extends { readonly name: string }>(named: readonly T[]): T[] {
  return [...named].sort((a, b) => compareNames(a.name, b.name));
}

function shown(list: VoterList): VoterList {
  return { ...list, people: sortedByName(list.people) };
}

function ofAnotherAccount(): ListOfAnotherAccountBody {
  return {
    error: {
      code: 'LIST_OF_ANOTHER_ACCOUNT',
      message: 'The list belongs to another account',
      details: [],
    },
  };
}

function conflictOf(refused: 'of-another-account' | 'changed' | 'too-many'): VoterListConflictBody {
  switch (refused) {
    case 'of-another-account':
      return ofAnotherAccount();
    case 'changed':
      return {
        error: {
          code: 'LIST_CHANGED',
          message: 'The list is no longer the one the request changes',
          details: [],
        },
      };
    case 'too-many':
      return {
        error: {
          code: 'TOO_MANY_LISTS',
          message: 'The account keeps as many lists as it can',
          details: [],
        },
      };
  }
}
