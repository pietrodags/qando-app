import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createFreshDatabase, testServerUrl } from './fresh-database.js';

/** Whether the server still has a database by that URL's name. */
async function exists(url: string): Promise<boolean> {
  const admin = new pg.Client({ connectionString: testServerUrl() });
  await admin.connect();
  try {
    const { rows } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      new URL(url).pathname.slice(1),
    ]);
    return rows.length === 1;
  } finally {
    await admin.end();
  }
}

// A pool's `end()` resolves once it has let go of its connections, before each has closed on
// the server: a test file that ends its pools and drops its database at once still has
// connections open when the drop arrives.
describe('a fresh database', () => {
  const clients: pg.Client[] = [];

  afterEach(async () => {
    await Promise.allSettled(clients.map((client) => client.end()));
    clients.length = 0;
  });

  /** A connection to the database, with the errors the server sends it. */
  async function connectionTo(url: string): Promise<{ client: pg.Client; errors: Error[] }> {
    const client = new pg.Client({ connectionString: url });
    const errors: Error[] = [];
    client.on('error', (error) => errors.push(error));
    await client.connect();
    clients.push(client);
    return { client, errors };
  }

  it('is dropped once a connection still open closes, without cutting it off', async () => {
    const database = await createFreshDatabase();
    const { client, errors } = await connectionTo(database.url);

    const dropped = database.drop();
    await delay(300);
    expect(await exists(database.url)).toBe(true);

    const closed = Date.now();
    await client.end();
    await dropped;

    // At once, not at the end of the time it gives a connection to close.
    expect(Date.now() - closed).toBeLessThan(1000);
    expect(await exists(database.url)).toBe(false);
    expect(errors).toEqual([]);
  });

  it('is dropped even when a connection never closes, cutting that one off', async () => {
    const database = await createFreshDatabase();
    const { errors } = await connectionTo(database.url);

    await database.drop();

    expect(await exists(database.url)).toBe(false);
    // The server terminates it (then the client reports its socket closed).
    expect(errors[0]).toMatchObject({ code: '57P01' });
  });
});
