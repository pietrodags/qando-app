import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFreshDatabase, type FreshDatabase } from '../test/fresh-database.js';
import { waitingInTheDatabase } from '../test/waiting-in-the-database.js';
import { migrationsFolder, runMigrations } from './migrate.js';

describe('runMigrations', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  async function appliedMigrations(): Promise<string[]> {
    const result = await pool.query<{ hash: string }>(
      'SELECT hash FROM drizzle.__drizzle_migrations ORDER BY created_at',
    );
    return result.rows.map((row) => row.hash);
  }

  it('applies every migration in the repository to an empty database', async () => {
    await runMigrations(pool);

    const expected = readMigrationFiles({ migrationsFolder }).map((migration) => migration.hash);
    expect(expected.length).toBeGreaterThan(0);
    expect(await appliedMigrations()).toEqual(expected);
  });

  it('applies nothing again when the database is up to date', async () => {
    const before = await appliedMigrations();

    await runMigrations(pool);

    expect(await appliedMigrations()).toEqual(before);
  });
});

describe('the migration that gives every event an owner', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0003_users_sessions_verifications');
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  async function eventBeforeAccounts(organizerName: string, organizerEmail: string) {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO events (public_id, results_id, management_token_hash, organizer_name,
         organizer_email, title, time_zone, deadline, closes_at, anonymous)
       VALUES ($1, $2, $3, $4, $5, 'Cena', 'Europe/Madrid', '2026-12-01',
         '2026-12-01T22:59:59Z', false)
       RETURNING id`,
      [randomUUID(), randomUUID(), randomUUID(), organizerName, organizerEmail],
    );
    return result.rows[0]!.id;
  }

  it('gives each existing event the verified account of its organizer email', async () => {
    const first = await eventBeforeAccounts('Ana', 'ana@example.com');
    const second = await eventBeforeAccounts('Ana G.', ' Ana@Example.com ');
    const other = await eventBeforeAccounts('Bea', 'bea@example.com');

    await runMigrations(pool);

    const owners = await pool.query<{
      event: string;
      email: string;
      name: string;
      email_verified: boolean;
    }>(
      `SELECT e.id AS event, u.email, u.name, u.email_verified
       FROM events e JOIN users u ON u.id = e.owner_id`,
    );
    const ownerOf = new Map(owners.rows.map((row) => [row.event, row]));
    expect(ownerOf.get(first)).toEqual({
      event: first,
      email: 'ana@example.com',
      name: 'Ana G.',
      email_verified: true,
    });
    expect(ownerOf.get(second)?.email).toBe('ana@example.com');
    expect(ownerOf.get(other)).toMatchObject({ email: 'bea@example.com', name: 'Bea' });
    const accounts = await pool.query('SELECT id FROM users');
    expect(accounts.rowCount).toBe(2);
  });
});

describe('the migration that queues "voting closed" for the events still open', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0005_voting_closed_for_open_events');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES ('ana', 'Ana', 'ana@example.com', true)`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  async function eventBefore(state: string, closing: string) {
    const result = await pool.query<{ id: string; closes_at: Date }>(
      `INSERT INTO events (owner_id, public_id, results_id, management_token_hash, organizer_name,
         organizer_email, title, time_zone, deadline, closes_at, anonymous, state)
       VALUES ('ana', $1, $2, $3, 'Ana', 'ana@example.com', 'Cena', 'Europe/Madrid',
         '2026-12-01', now() + $4::interval, false, $5)
       RETURNING id, closes_at`,
      [randomUUID(), randomUUID(), randomUUID(), closing, state],
    );
    return result.rows[0]!;
  }

  it('queues it a minute after the closing of each event still open, and of no other', async () => {
    const open = await eventBefore('open', '3 days');
    await eventBefore('open', '-1 day');
    await eventBefore('closed', '3 days');
    await eventBefore('confirmed', '3 days');

    await runMigrations(pool);

    const queued = await pool.query<{
      event_id: string;
      type: string;
      recipient: string;
      scheduled_at: Date;
      status: string;
      attempts: number;
    }>('SELECT event_id, type, recipient, scheduled_at, status, attempts FROM notifications');
    expect(queued.rows).toEqual([
      {
        event_id: open.id,
        type: 'voting_closed',
        recipient: 'ana@example.com',
        scheduled_at: new Date(open.closes_at.getTime() + 60_000),
        status: 'pending',
        attempts: 0,
      },
    ]);
  });
});

describe('the migration that leaves the organizer name to the account', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0012_organizer_name_of_the_account');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES
         ('ana', 'Anita', 'ana@example.com', true), ('bea', 'Bea', 'bea@example.com', true),
         ('carla', '', 'carla@example.com', true)`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it('names each account after its most recently created event, and keeps the name of one without events', async () => {
    await eventNamed(pool, 'ana', 'Ana María', '2026-06-02T10:00:00Z');
    await eventNamed(pool, 'ana', 'Ana', '2026-06-01T10:00:00Z');

    await runMigrations(pool);

    const named = await pool.query('SELECT id, name FROM users ORDER BY id');
    expect(named.rows).toEqual([
      { id: 'ana', name: 'Ana María' },
      { id: 'bea', name: 'Bea' },
      { id: 'carla', name: '' },
    ]);
  });
});

describe('the migration that lets an event be stored without the organizer name', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0013_organizer_name_not_required');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified, updated_at) VALUES
         ('ana', 'Ana', 'ana@example.com', true, '2026-12-27T10:00:00Z'),
         ('bea', 'Beatriz', 'bea@example.com', true, '2026-12-30T10:00:00Z'),
         ('carla', 'Carla', 'carla@example.com', true, '2026-06-01T10:00:00Z'),
         ('dora', 'Dora', 'dora@example.com', true, '2026-06-01T10:00:00Z')`,
    );
    await eventNamed(pool, 'ana', 'Ana María', '2026-12-29T10:00:00Z');
    await eventNamed(pool, 'ana', 'Anita', '2026-12-28T10:00:00Z');
    await eventNamed(pool, 'bea', 'Bea', '2026-12-29T10:00:00Z');
    await eventNamed(pool, 'dora', 'Dorita', '2026-12-26T15:25:59Z');
    await runMigrations(pool);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const accountOf = async (id: string): Promise<unknown> =>
    (await pool.query('SELECT name, updated_at FROM users WHERE id = $1', [id])).rows[0];

  it('names an account after its last event, when that is newer than its last update', async () => {
    expect(await accountOf('ana')).toEqual({
      name: 'Ana María',
      updated_at: new Date('2026-12-27T10:00:00Z'),
    });
  });

  it.each([
    ['updated since its last event', 'bea', 'Beatriz'],
    ['without events', 'carla', 'Carla'],
    ['whose last event left was already read by the migration before', 'dora', 'Dora'],
  ])('keeps the name of an account %s', async (_case, id, name) => {
    expect(await accountOf(id)).toMatchObject({ name });
  });
});

describe('the migration that takes the organizer name out of the events', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0014_organizer_name_dropped');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES ('ana', 'Ana', 'ana@example.com', true)`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it('keeps the events and the name of their account', async () => {
    await eventNamed(pool, 'ana', 'Anita', '2026-06-01T10:00:00Z');

    await runMigrations(pool);

    const stored = await pool.query<Record<string, unknown>>(
      'SELECT e.*, u.name FROM events e JOIN users u ON u.id = e.owner_id',
    );
    expect(stored.rows).toEqual([expect.objectContaining({ title: 'Cena', name: 'Ana' })]);
    expect(stored.rows[0]).not.toHaveProperty('organizer_name');
  });
});

describe('the migration that adds the tables of the applications allowed to act for an account', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0009_signing_keys_oauth_tables');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES ('ana', 'Ana', 'ana@example.com', true)`,
    );
    await pool.query(
      `INSERT INTO sessions (id, token, user_id, expires_at)
       VALUES ('browser', 'session-token', 'ana', now() + interval '90 days')`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  async function applicationTables(): Promise<string[]> {
    const result = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND (table_name = 'signing_keys' OR table_name LIKE 'oauth\\_%')
       ORDER BY table_name`,
    );
    return result.rows.map((row) => row.table_name);
  }

  it('creates them beside the accounts and sessions already stored, which can be given tokens', async () => {
    const before = await applicationTables();

    await runMigrations(pool);

    expect(before).toEqual([]);
    expect(await applicationTables()).toEqual([
      'oauth_access_tokens',
      'oauth_client_assertions',
      'oauth_client_resources',
      'oauth_clients',
      'oauth_consents',
      'oauth_refresh_tokens',
      'oauth_resources',
      'signing_keys',
    ]);
    await pool.query(
      `INSERT INTO oauth_clients (id, client_id, redirect_uris)
       VALUES ('application', 'assistant', '{https://assistant.example/callback}')`,
    );
    await pool.query(
      `INSERT INTO oauth_refresh_tokens (id, token, client_id, session_id, user_id, scopes)
       VALUES ('refresh', 'refresh-token', 'assistant', 'browser', 'ana', '{openid}')`,
    );
    const granted = await pool.query<{ email: string; session: string; application: string }>(
      `SELECT u.email, s.token AS session, r.client_id AS application
       FROM oauth_refresh_tokens r
       JOIN users u ON u.id = r.user_id
       JOIN sessions s ON s.id = r.session_id`,
    );
    expect(granted.rows).toEqual([
      { email: 'ana@example.com', session: 'session-token', application: 'assistant' },
    ]);
  });
});

describe('the migration that keeps one consent per account and application', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0010_one_consent_per_account_and_application');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified)
       VALUES ('ana', 'Ana', 'ana@example.com', true), ('bea', 'Bea', 'bea@example.com', true)`,
    );
    await pool.query(
      `INSERT INTO oauth_clients (id, client_id, redirect_uris)
       VALUES ('one', 'claude', '{https://claude.example/callback}'),
              ('other', 'chatgpt', '{https://chatgpt.example/callback}')`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const consent = (
    id: string,
    userId: string,
    clientId: string,
    scopes: string,
    answered: string,
  ) =>
    pool.query(
      `INSERT INTO oauth_consents (id, client_id, user_id, scopes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [id, clientId, userId, scopes, answered],
    );

  it('keeps the latest answer where an account allowed the same application twice, and no second one after', async () => {
    await consent('first', 'ana', 'claude', '{events:read}', '2026-11-20T10:00:00Z');
    await consent('latest', 'ana', 'claude', '{events:read,events:manage}', '2026-11-25T10:00:00Z');
    await consent('between', 'ana', 'claude', '{events:manage}', '2026-11-22T10:00:00Z');
    await consent('another-application', 'ana', 'chatgpt', '{events:read}', '2026-11-21T10:00:00Z');
    await consent('another-account', 'bea', 'claude', '{events:read}', '2026-11-21T10:00:00Z');

    await runMigrations(pool);

    const kept = await pool.query<{ id: string; scopes: string[] }>(
      'SELECT id, scopes FROM oauth_consents ORDER BY id',
    );
    expect(kept.rows).toEqual([
      { id: 'another-account', scopes: ['events:read'] },
      { id: 'another-application', scopes: ['events:read'] },
      { id: 'latest', scopes: ['events:read', 'events:manage'] },
    ]);
    await expect(
      consent('again', 'ana', 'claude', '{events:read}', '2026-11-26T10:00:00Z'),
    ).rejects.toMatchObject({ code: '23505' });
  });
});

describe('the migration that has every event say what it asks of its voters', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeEach(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0017_voter_identity_of_every_event');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES ('ana', 'Ana', 'ana@example.com', true)`,
    );
  });

  afterEach(async () => {
    await pool.end();
    await database.drop();
  });

  const eventAsking = (title: string, anonymous: boolean | null, voterIdentity: string | null) =>
    pool.query(
      `INSERT INTO events (owner_id, public_id, results_id, management_token_hash, organizer_email,
         title, time_zone, deadline, closes_at, anonymous, voter_identity)
       VALUES ('ana', $1, $2, $3, 'ana@example.com', $4, 'Europe/Madrid', '2026-12-01',
         '2026-12-01T22:59:59.999Z', $5, $6)`,
      [randomUUID(), randomUUID(), randomUUID(), title, anonymous, voterIdentity],
    );

  const asked = async () => {
    const stored = await pool.query<{ title: string; voter_identity: string }>(
      'SELECT title, voter_identity FROM events ORDER BY title',
    );
    return stored.rows;
  };

  it('reads it from `anonymous` for the events stored with that alone, and changes no other', async () => {
    await eventAsking('Boda', true, null);
    await eventAsking('Cena', false, null);
    await eventAsking('Partido', false, 'named');
    await eventAsking('Regalo', true, 'anonymous');
    await eventAsking('Viaje', false, 'verified');

    await runMigrations(pool);

    expect(await asked()).toEqual([
      { title: 'Boda', voter_identity: 'anonymous' },
      { title: 'Cena', voter_identity: 'named' },
      { title: 'Partido', voter_identity: 'named' },
      { title: 'Regalo', voter_identity: 'anonymous' },
      { title: 'Viaje', voter_identity: 'verified' },
    ]);
  });

  it('takes after it an event without `anonymous`, one with both from the version of the API before, and none that does not say it', async () => {
    await migrateBefore(pool, '0018_voter_identity_alone');

    await eventAsking('Boda', null, 'verified');
    await eventAsking('Regalo', true, 'anonymous');
    await expect(eventAsking('Cena', false, null)).rejects.toMatchObject({
      code: '23502',
      column: 'voter_identity',
    });

    expect(await asked()).toHaveLength(2);
  });

  it('has a vote sent meanwhile wait for it, and fails neither', async () => {
    await eventAsking('Boda', true, null);
    await eventAsking('Cena', false, null);
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`SELECT id FROM events WHERE title = 'Cena' FOR UPDATE`);
      const migrating = runMigrations(pool);
      await waitingInTheDatabase(pool, 1);
      const voting = pool.query(`SELECT voter_identity FROM events WHERE title = 'Boda' FOR SHARE`);
      const both = Promise.all([voting, migrating]);
      await waitingInTheDatabase(pool, 2);
      await holder.query('COMMIT');

      expect((await both)[0].rows).toEqual([{ voter_identity: 'anonymous' }]);
    } finally {
      await holder.query('ROLLBACK');
      holder.release();
    }
  });
});

describe('the migration that leaves `anonymous` to the version of the API before', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeEach(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0019_anonymous_dropped');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES ('ana', 'Ana', 'ana@example.com', true)`,
    );
  });

  afterEach(async () => {
    await pool.end();
    await database.drop();
  });

  it('keeps the column that version writes, and compares it with nothing', async () => {
    await pool.query(
      `INSERT INTO events (owner_id, public_id, results_id, management_token_hash, organizer_email,
         title, time_zone, deadline, closes_at, anonymous, voter_identity)
       VALUES ('ana', $1, $2, $3, 'ana@example.com', 'Cena', 'Europe/Madrid', '2026-12-01',
         '2026-12-01T22:59:59.999Z', true, 'anonymous')`,
      [randomUUID(), randomUUID(), randomUUID()],
    );

    const checks = await pool.query(
      `SELECT conname FROM pg_constraint WHERE conrelid = 'events'::regclass AND contype = 'c'`,
    );
    expect(checks.rows).toEqual([]);
  });
});

describe('the migration that takes `anonymous` out of the events', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, '0019_anonymous_dropped');
    await pool.query(
      `INSERT INTO users (id, name, email, email_verified) VALUES ('ana', 'Ana', 'ana@example.com', true)`,
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it('keeps the events and what each asks of its voters', async () => {
    await pool.query(
      `INSERT INTO events (owner_id, public_id, results_id, management_token_hash, organizer_email,
         title, time_zone, deadline, closes_at, anonymous, voter_identity)
       SELECT 'ana', title, title, title, 'ana@example.com', title, 'Europe/Madrid', '2026-12-01',
         '2026-12-01T22:59:59.999Z', anonymous, voter_identity::voter_identity
       FROM (VALUES ('Boda', true, 'anonymous'), ('Cena', false, 'named'),
         ('Regalo', NULL, 'anonymous'), ('Viaje', NULL, 'verified'))
         AS stored (title, anonymous, voter_identity)`,
    );

    await runMigrations(pool);

    const stored = await pool.query<Record<string, unknown>>('SELECT * FROM events ORDER BY title');
    expect(stored.rows).toMatchObject([
      { title: 'Boda', voter_identity: 'anonymous' },
      { title: 'Cena', voter_identity: 'named' },
      { title: 'Regalo', voter_identity: 'anonymous' },
      { title: 'Viaje', voter_identity: 'verified' },
    ]);
    expect(stored.rows[0]).not.toHaveProperty('anonymous');
  });
});

const eventNamed = (pool: pg.Pool, ownerId: string, organizerName: string, createdAt: string) =>
  pool.query(
    `INSERT INTO events (owner_id, public_id, results_id, management_token_hash, organizer_name,
       organizer_email, title, time_zone, deadline, closes_at, anonymous, created_at)
     VALUES ($1, $2, $3, $4, $5, 'ana@example.com', 'Cena', 'Europe/Madrid', '2026-12-01',
       '2026-12-01T22:59:59.999Z', false, $6)`,
    [ownerId, randomUUID(), randomUUID(), randomUUID(), organizerName, createdAt],
  );

describe.each([
  { tag: '0022_event_voters', readAfterTheEvent: 'participations' },
  { tag: '0023_event_voter_links', readAfterTheEvent: 'event_voters' },
])('the migration $tag', ({ tag, readAfterTheEvent }) => {
  let database: FreshDatabase;
  let pool: pg.Pool;

  beforeEach(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await migrateBefore(pool, tag);
  });

  afterEach(async () => {
    await pool.end();
    await database.drop();
  });

  it('waits for a vote on its way, and fails neither', async () => {
    const voting = await pool.connect();
    try {
      await voting.query('BEGIN');
      await voting.query('SELECT id FROM events FOR SHARE');
      const migrating = runMigrations(pool);
      await waitingInTheDatabase(pool, 1);

      await voting.query(`SELECT id FROM ${readAfterTheEvent}`);
      await voting.query('COMMIT');

      await expect(migrating).resolves.toBeUndefined();
    } finally {
      await voting.query('ROLLBACK');
      voting.release();
    }
  });
});

async function migrateBefore(pool: pg.Pool, tag: string): Promise<void> {
  const copy = await mkdtemp(join(tmpdir(), 'qando-migrations-'));
  await cp(migrationsFolder, copy, { recursive: true });
  const journalPath = join(copy, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const cut = journal.entries.findIndex((entry) => entry.tag === tag);
  if (cut < 0) throw new Error(`No migration ${tag}`);
  journal.entries = journal.entries.slice(0, cut);
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle({ client: pool }), { migrationsFolder: copy });
  await rm(copy, { recursive: true, force: true });
}
