import { createHash } from 'node:crypto';
import type { VoterList } from '@qando/contracts/voter-lists';
import { MAX_VOTER_LISTS } from '@qando/domain';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { users, voterListPeople, voterLists } from '../../db/schema.js';
import type { ListToSave, VoterLists } from './voter-lists.js';

const withItsPeople = { people: { columns: { name: true } } } as const;

export function createVoterLists(db: Pick<Database, 'query' | 'transaction'>): VoterLists {
  return {
    of: async (accountId) => {
      const lists = await db.query.voterLists.findMany({
        columns: { id: true, name: true },
        with: withItsPeople,
        where: eq(voterLists.ownerId, accountId),
        orderBy: [asc(voterLists.createdAt), asc(voterLists.id)],
      });
      return lists.map(withVersion);
    },

    save: (accountId, list, from) =>
      db.transaction(async (tx) => {
        const [account] = await held(tx, accountId);
        if (!account) throw new Error('The account of the session no longer exists');

        const mine = eq(voterLists.ownerId, accountId);
        const kept = await tx.query.voterLists.findFirst({
          columns: { name: true, ownerId: true },
          with: withItsPeople,
          where: eq(voterLists.id, list.id),
        });
        if (kept && kept.ownerId !== accountId) return { status: 'of-another-account' };
        const current = kept && versionOf(kept);
        if (current !== from && current !== versionOf(list)) return { status: 'changed' };
        if (!kept && (await tx.$count(voterLists, mine)) >= MAX_VOTER_LISTS) {
          return { status: 'too-many' };
        }
        const [saved] = await tx
          .insert(voterLists)
          .values({ id: list.id, ownerId: accountId, name: list.name })
          .onConflictDoUpdate({
            target: voterLists.id,
            set: { name: list.name },
            setWhere: mine,
          })
          .returning({ id: voterLists.id, name: voterLists.name });
        if (!saved) return { status: 'of-another-account' };
        await tx.delete(voterListPeople).where(eq(voterListPeople.listId, saved.id));
        const people = await tx
          .insert(voterListPeople)
          .values(list.people.map(({ name }) => ({ listId: saved.id, name })))
          .returning({ name: voterListPeople.name });
        return { status: 'saved', list: withVersion({ ...saved, people }) };
      }),

    delete: (accountId, listId) =>
      db.transaction(async (tx) => {
        await held(tx, accountId);
        const itself = eq(voterLists.id, listId);
        await tx.delete(voterLists).where(and(itself, eq(voterLists.ownerId, accountId)));
        return (await tx.$count(voterLists, itself)) === 0 ? 'deleted' : 'of-another-account';
      }),
  };
}

/** The changes to an account's lists come one after the other: each finds what the last left. */
function held(tx: Pick<Database, 'select'>, accountId: string) {
  return tx.select({ id: users.id }).from(users).where(eq(users.id, accountId)).for('update');
}

const withVersion = (list: ListToSave): VoterList => ({ ...list, version: versionOf(list) });

/** Worked out from what the list holds, so that whatever changes it changes the version too. */
function versionOf({ name, people }: Pick<VoterList, 'name' | 'people'>): string {
  const names = people.map((person) => person.name).sort();
  return createHash('sha256')
    .update(JSON.stringify([name, names]))
    .digest('base64url');
}
