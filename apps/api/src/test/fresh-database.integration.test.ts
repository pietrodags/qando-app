import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createFreshDatabase, testServerUrl } from './fresh-database.js';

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

// On a loaded computer, creating a database and dropping it takes several seconds.
describe('a fresh database', { timeout: 30_000 }, () => {
  const clients: pg.Client[] = [];

  afterEach(async () => {
    await Promise.allSettled(clients.map((client) => client.end()));
    clients.length = 0;
  });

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

    // Longer than a test may take: a drop that waits it out never passes, on any computer.
    const dropped = database.drop(60_000);
    // Past the default time: a drop that kept to it, or to a pause as long, cuts this one off.
    await delay(2500);
    expect(await exists(database.url)).toBe(true);

    await client.end();
    await dropped;

    expect(await exists(database.url)).toBe(false);
    expect(errors).toEqual([]);
  });

  it('is dropped even when a connection never closes, cutting that one off', async () => {
    const database = await createFreshDatabase();
    const { errors } = await connectionTo(database.url);

    const asked = Date.now();
    await database.drop();

    expect(Date.now() - asked).toBeGreaterThanOrEqual(2000);
    expect(await exists(database.url)).toBe(false);
    // The server terminates it (then the client reports its socket closed).
    expect(errors[0]).toMatchObject({ code: '57P01' });
  });
});
