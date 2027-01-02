import { createHash } from 'node:crypto';
import type { VoterList } from '@qando/contracts/voter-lists';
import { MAX_LIST_PEOPLE, MAX_VOTER_LISTS, newcomersTo, sameVoterName } from '@qando/domain';
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { users, voterListPeople, voterLists } from '../../db/schema.js';
import type { ListToSave, SavedLists, VoterLists } from './voter-lists.js';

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
        // Read once it is held: somebody joining it (`savedListsIn`) holds the list, not the
        // account.
        await heldList(tx, eq(voterLists.id, list.id));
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

/** `tx` is a transaction: a list that somebody joins is held until it ends. */
export function savedListsIn(tx: Pick<Database, 'query' | 'select' | 'insert'>): SavedLists {
  const kept = (accountId: string | undefined, listId: string) =>
    and(
      eq(voterLists.id, listId),
      // Said, as `and` drops a condition that is undefined and would find anybody's list.
      accountId === undefined ? sql`false` : eq(voterLists.ownerId, accountId),
    );
  return {
    find: async (accountId, listId) => {
      // In one statement, as nothing holds the list: its name and its people are of one save.
      const list = await tx.query.voterLists.findFirst({
        columns: { id: true, name: true },
        with: withItsPeople,
        where: kept(accountId, listId),
      });
      return list && withVersion(list);
    },

    join: async (accountId, listId, people) => {
      const [list] = await heldList(tx, kept(accountId, listId));
      if (!list) return;
      const listed = await tx
        .select({ name: voterListPeople.name })
        .from(voterListPeople)
        .where(eq(voterListPeople.listId, list.id));
      const joining = newcomersTo(listed, people).people.slice(0, MAX_LIST_PEOPLE - listed.length);
      if (joining.length === 0) return;
      await tx
        .insert(voterListPeople)
        .values(joining.map(({ name }) => ({ listId: list.id, name })));
    },
  };
}

/**
 * Whoever has the name on the list, whichever account keeps it, for somebody who asks for their
 * data to be deleted. `tx` is a transaction: the list is held until it ends.
 */
export async function personOnSavedList(
  tx: Pick<Database, 'select' | 'delete'>,
  listId: string,
  name: string,
): Promise<{ readonly name: string; takeOff(): Promise<void> } | undefined> {
  await heldList(tx, eq(voterLists.id, listId));
  const people = await tx
    .select({ id: voterListPeople.id, name: voterListPeople.name })
    .from(voterListPeople)
    .where(eq(voterListPeople.listId, listId));
  const person = people.find((listed) => sameVoterName(listed.name, name));
  return (
    person && {
      name: person.name,
      takeOff: async () => {
        // No list is kept with nobody: it goes with its last person.
        await (people.length === 1
          ? tx.delete(voterLists).where(eq(voterLists.id, listId))
          : tx.delete(voterListPeople).where(eq(voterListPeople.id, person.id)));
      },
    }
  );
}

function heldList(tx: Pick<Database, 'select'>, which: SQL | undefined) {
  return tx.select({ id: voterLists.id }).from(voterLists).where(which).for('update');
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
