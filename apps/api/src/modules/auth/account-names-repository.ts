import { eq } from 'drizzle-orm';
import type { Database } from '../../db/database.js';
import { users } from '../../db/schema.js';
import type { AccountNames } from './account-name.js';

export function createAccountNames(db: Database): AccountNames {
  return {
    async change(accountId, name) {
      const [account] = await db
        .update(users)
        .set({ name, updatedAt: new Date() })
        .where(eq(users.id, accountId))
        .returning({ name: users.name, email: users.email });
      if (!account) throw new Error('The account of the session no longer exists');
      return account;
    },
  };
}
