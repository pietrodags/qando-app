import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';

/** The same relative path from `src/db` and `dist/db`. */
export const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

/** The pending migrations run in one transaction: all of them are applied, or none. */
export async function runMigrations(pool: pg.Pool): Promise<void> {
  await migrate(drizzle({ client: pool }), { migrationsFolder });
}
