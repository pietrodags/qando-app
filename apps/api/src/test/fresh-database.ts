import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

/** A database created empty for one test file and dropped afterwards. */
export interface FreshDatabase {
  url: string;
  /**
   * Drops the database once its connections have closed, or after a while cutting off those
   * left open: a pool's `end()` resolves before its connections have closed on the server, and
   * one cut off by the drop raises an error in the test file.
   */
  drop(): Promise<void>;
}

/** How long a drop waits for the database's connections to close before cutting them off. */
const closingTime = 2000;

/** The server the integration tests use; CI runs a PostgreSQL service for it. */
export function testServerUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set: integration tests need a PostgreSQL server ' +
        '(e.g. postgres://postgres:postgres@localhost:5432/postgres)',
    );
  }
  return url;
}

export async function createFreshDatabase(): Promise<FreshDatabase> {
  const serverUrl = testServerUrl();
  const name = `qando_test_${randomBytes(6).toString('hex')}`;
  await withAdmin(serverUrl, (admin) => admin.query(`CREATE DATABASE ${name}`));

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;

  return {
    url: url.toString(),
    drop: () =>
      withAdmin(serverUrl, async (admin) => {
        await connectionsClosed(admin, name);
        await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      }),
  };
}

/** Resolves once no connection to the database is left, or after `closingTime`. */
async function connectionsClosed(admin: pg.Client, name: string): Promise<void> {
  const deadline = Date.now() + closingTime;
  for (;;) {
    const { rows } = await admin.query<{ open: number }>(
      'SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    if (rows[0]?.open === 0 || Date.now() >= deadline) return;
    await delay(20);
  }
}

async function withAdmin(serverUrl: string, run: (admin: pg.Client) => Promise<unknown>) {
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  try {
    await run(admin);
  } finally {
    await admin.end();
  }
}
