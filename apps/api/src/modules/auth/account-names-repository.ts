import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { users } from '../../db/schema.js';
import type { AccountNames } from './account-name.js';

const shown = { name: users.name, email: users.email };

export function createAccountNames(db: Database): AccountNames {
  return {
    async change(accountId, name, ifStill) {
      const itself = eq(users.id, accountId);
      const [changed] = await db
        .update(users)
        .set({ name, updatedAt: new Date() })
        .where(
          and(itself, ifStill && and(eq(users.email, ifStill.email), eq(users.name, ifStill.name))),
        )
        .returning(shown);
      if (changed) return changed;
      const [unchanged] = await db.select(shown).from(users).where(itself);
      if (!unchanged) throw new Error('The account of the session no longer exists');
      return unchanged;
    },
  };
}
