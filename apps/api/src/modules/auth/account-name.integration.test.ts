import type { SignedInAccount } from '@qando/contracts/auth';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { users } from '../../db/schema.js';
import { composeEventEmail } from '../../email/event-emails.js';
import { seedEvent } from '../../seed/seed-event.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import {
  testDependencies,
  testFingerprintOf,
  testSessionCookie,
  testTrustedOrigin,
} from '../../test/test-dependencies.js';
import { createPublicEvents } from '../public-events/public-events-repository.js';
import { createEventResults } from '../results/results-repository.js';
import { createAccountNames } from './account-names-repository.js';

describe('PATCH /api/me against PostgreSQL', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await runMigrations(pool);
    db = createDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const app = () =>
    createApp({
      ...testDependencies(),
      accountNames: createAccountNames(db),
      publicEvents: createPublicEvents(db),
    });

  const accountOf = async (email: string) => {
    const [account] = await db.select().from(users).where(eq(users.email, email));
    if (!account) throw new Error('The account of the test is not stored');
    return account;
  };

  const change = async (email: string, name: string, ifStill?: SignedInAccount) =>
    request(app())
      .patch('/api/me')
      .set('Cookie', `${testSessionCookie}=${(await accountOf(email)).id}`)
      .set('Origin', testTrustedOrigin)
      .send({ name, ifStill });

  const seeded = (name: string, title: string) =>
    seedEvent(db, {
      title,
      organizer: { name, email: `${name.toLowerCase()}@example.com` },
      deadline: '2026-07-01',
      options: ['2026-07-06'],
    });

  it('reaches the events of the account already created, on the voting page, for their organizer and in the emails sent from then on, and those of no other', async () => {
    const cena = await seeded('Ana', 'Cena de verano');
    const viaje = await seeded('Ana', 'Viaje');
    const other = await seeded('Bea', 'Comida');

    const response = await change('ana@example.com', ' Ana María ');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Ana María', email: 'ana@example.com' });
    const organizerAt = async (path: string) =>
      ((await request(app()).get(path)).body as { organizerName: string }).organizerName;
    expect(await organizerAt(`/api/public/events/${cena.publicId}`)).toBe('Ana María');
    expect(await organizerAt(`/api/public/events/${viaje.publicId}`)).toBe('Ana María');
    expect(await organizerAt(`/api/public/events/${other.publicId}`)).toBe('Bea');
    const results = await createEventResults(db, testFingerprintOf).ofOrganizer({
      eventId: cena.eventId,
    } as never);
    expect(results?.organizerName).toBe('Ana María');
    if (cena.eventId === null) throw new Error('The event of the test was seeded cancelled');
    const email = await composeEventEmail('https://qando.test')(
      { eventId: cena.eventId, type: 'summary' },
      db as never,
    );
    expect(email.text).toContain('Ana María');
  });

  it('stamps the account as changed', async () => {
    await seeded('Carla', 'Cena');
    const before = await accountOf('carla@example.com');

    await change('carla@example.com', 'Carlota');

    const after = await accountOf('carla@example.com');
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  describe('for an account as the page showed it', () => {
    const emailOf = (id: string) => `${id}@example.com`;

    async function account(id: string, name: string): Promise<SignedInAccount> {
      await db.insert(users).values({ id, name, email: emailOf(id), emailVerified: true });
      return { name, email: emailOf(id) };
    }

    it('gives the name to the account still like that', async () => {
      const nameless = await account('dora', '');

      const response = await change(emailOf('dora'), 'Dora', nameless);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ name: 'Dora', email: emailOf('dora') });
      expect((await accountOf(emailOf('dora'))).name).toBe('Dora');
    });

    it.each([
      ['another account, without a name either', 'elsa', '', { name: '', email: emailOf('dora') }],
      ['the account, named since', 'fina', 'Fina', { name: '', email: emailOf('fina') }],
    ])('changes nothing in %s, and answers it as it is', async (_case, id, name, shown) => {
      const stored = await account(id, name);
      const before = await accountOf(emailOf(id));

      const response = await change(emailOf(id), 'Dora', shown);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(stored);
      expect(await accountOf(emailOf(id))).toEqual(before);
    });

    it('gives one alone of two names sent at once', async () => {
      const nameless = await account('gala', '');

      const answers = await Promise.all(
        ['Gala', 'Galia'].map((name) => change(emailOf('gala'), name, nameless)),
      );

      const { name } = await accountOf(emailOf('gala'));
      expect(['Gala', 'Galia']).toContain(name);
      expect(answers.map(({ body }) => (body as SignedInAccount).name)).toEqual([name, name]);
    });
  });

  it.each([
    ['whatever it was', undefined],
    ['as the page showed it', { name: '', email: 'gone@example.com' }],
  ])(
    'answers 500 for an account deleted since the session was read, %s',
    async (_case, ifStill) => {
      const failures: unknown[] = [];

      const response = await request(
        createApp({
          ...testDependencies(),
          accountNames: createAccountNames(db),
          logError: (entry) => failures.push(entry),
        }),
      )
        .patch('/api/me')
        .set('Cookie', `${testSessionCookie}=gone`)
        .set('Origin', testTrustedOrigin)
        .send({ name: 'Ana', ifStill });

      expect(response.status).toBe(500);
      expect(failures).toHaveLength(1);
    },
  );
});
