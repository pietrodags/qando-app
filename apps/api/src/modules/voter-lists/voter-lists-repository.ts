import { MAX_VOTER_LISTS } from '@qando/domain';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { users, voterListPeople, voterLists } from '../../db/schema.js';
import type { VoterLists } from './voter-lists.js';

export function createVoterLists(db: Database): VoterLists {
  return {
    of: (accountId) =>
      db.query.voterLists.findMany({
        columns: { id: true, name: true },
        with: { people: { columns: { name: true } } },
        where: eq(voterLists.ownerId, accountId),
      }),

    save: (accountId, { id, name, people }) =>
      db.transaction(async (tx) => {
        // Held, so that two lists saved at once are counted one after the other.
        const [account] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, accountId))
          .for('update');
        if (!account) throw new Error('The account of the session no longer exists');

        const own = eq(voterLists.ownerId, accountId);
        const kept = await tx.$count(voterLists, and(own, eq(voterLists.id, id)));
        if (kept === 0 && (await tx.$count(voterLists, own)) >= MAX_VOTER_LISTS) return 'too-many';

        const [saved] = await tx
          .insert(voterLists)
          .values({ id, ownerId: accountId, name })
          .onConflictDoUpdate({ target: voterLists.id, set: { name }, setWhere: own })
          .returning({ id: voterLists.id });
        if (!saved) return 'of-another-account';
        await tx.delete(voterListPeople).where(eq(voterListPeople.listId, saved.id));
        await tx
          .insert(voterListPeople)
          .values(people.map((person) => ({ listId: saved.id, name: person.name })));
        return 'saved';
      }),

    delete: async (accountId, listId) => {
      await db
        .delete(voterLists)
        .where(and(eq(voterLists.id, listId), eq(voterLists.ownerId, accountId)));
    },
  };
}
