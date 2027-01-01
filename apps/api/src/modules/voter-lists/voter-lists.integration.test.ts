import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { users, voterListPeople, voterLists as listsTable } from '../../db/schema.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import type { VoterLists } from './voter-lists.js';
import { createVoterLists } from './voter-lists-repository.js';

describe('the lists of who votes, against PostgreSQL', () => {
  let database: FreshDatabase;
  let pool: pg.Pool;
  let db: Database;
  let voterLists: VoterLists;

  beforeAll(async () => {
    database = await createFreshDatabase();
    pool = new pg.Pool({ connectionString: database.url });
    await runMigrations(pool);
    db = createDatabase(pool);
    voterLists = createVoterLists(db);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  beforeEach(async () => {
    await db.delete(users);
    await db
      .insert(users)
      .values(['ana', 'luis'].map((id) => ({ id, name: '', email: `${id}@example.com` })));
  });

  const listOf = (name: string, ...people: string[]) => ({
    id: randomUUID(),
    name,
    people: people.map((person) => ({ name: person })),
  });

  /** The repository answers no order: the router gives it. */
  const keptBy = async (accountId: string) =>
    (await voterLists.of(accountId))
      .map(({ id, name, people }) => ({ id, name, people: people.map((one) => one.name).sort() }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));

  it('keeps a list with its people for the account, and for no other', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const padel = listOf('Pádel', 'Marta');

    expect(await voterLists.save('ana', family)).toBe('saved');
    expect(await voterLists.save('ana', padel)).toBe('saved');

    expect(await keptBy('ana')).toEqual([
      { id: family.id, name: 'Familia', people: ['Ana', 'Hugo'] },
      { id: padel.id, name: 'Pádel', people: ['Marta'] },
    ]);
    expect(await keptBy('luis')).toEqual([]);
  });

  it('keeps once a list sent again, as when the answer was lost', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');

    await voterLists.save('ana', family);
    expect(await voterLists.save('ana', family)).toBe('saved');

    expect(await keptBy('ana')).toEqual([{ ...family, people: ['Ana', 'Hugo'] }]);
  });

  it('puts the whole list in place of what it was, and leaves the others', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const padel = listOf('Pádel', 'Hugo');
    await voterLists.save('ana', family);
    await voterLists.save('ana', padel);

    await voterLists.save('ana', { ...listOf('La familia', 'Ana', 'Inés'), id: family.id });

    expect(await keptBy('ana')).toEqual([
      { id: family.id, name: 'La familia', people: ['Ana', 'Inés'] },
      { id: padel.id, name: 'Pádel', people: ['Hugo'] },
    ]);
  });

  it('keeps one version whole when two are saved at once', async () => {
    const family = listOf('Familia', 'Ana');
    const versions = Array.from({ length: 6 }, (_, index) => ({
      ...listOf(`Versión ${index}`, `Ana ${index}`, `Hugo ${index}`),
      id: family.id,
    }));

    await Promise.all(versions.map((version) => voterLists.save('ana', version)));

    const [kept] = await keptBy('ana');
    const last = versions.find(({ name }) => name === kept?.name);
    expect(kept?.people).toEqual(last?.people.map(({ name }) => name));
  });

  it('neither changes nor answers the list of another account', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    await voterLists.save('ana', family);

    const saved = await voterLists.save('luis', { ...listOf('Mía', 'Luis'), id: family.id });

    expect(saved).toBe('of-another-account');
    expect(await keptBy('ana')).toEqual([{ ...family, people: ['Ana', 'Hugo'] }]);
    expect(await keptBy('luis')).toEqual([]);
  });

  describe('with fifty lists', () => {
    const fifty = Array.from({ length: 50 }, (_, index) => listOf(`Lista ${index}`, 'Ana'));

    beforeEach(async () => {
      await db
        .insert(listsTable)
        .values(fifty.slice(1).map(({ id, name }) => ({ id, name, ownerId: 'ana' })));
      expect(await voterLists.save('ana', fifty[0]!)).toBe('saved');
    });

    it('takes no more, whoever else keeps some', async () => {
      expect(await voterLists.save('ana', listOf('Otra', 'Ana'))).toBe('too-many');
      expect(await voterLists.save('luis', listOf('Otra', 'Ana'))).toBe('saved');
      expect(await db.$count(listsTable, eq(listsTable.ownerId, 'ana'))).toBe(50);
    });

    it('still changes those it has, their ID written in any case', async () => {
      const first = { ...listOf('Familia', 'Hugo'), id: fifty[0]!.id.toUpperCase() };

      expect(await voterLists.save('ana', first)).toBe('saved');

      expect((await keptBy('ana'))[0]).toEqual({
        id: fifty[0]!.id,
        name: 'Familia',
        people: ['Hugo'],
      });
    });

    it('takes one more once one is deleted, and only one of several sent at once', async () => {
      await voterLists.delete('ana', fifty[1]!.id);

      const saved = await Promise.all(
        ['Una', 'Otra', 'Más'].map((name) => voterLists.save('ana', listOf(name, 'Ana'))),
      );

      expect(saved.toSorted()).toEqual(['saved', 'too-many', 'too-many']);
    });
  });

  it('deletes a list with its people, and no other', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const padel = listOf('Pádel', 'Marta');
    await voterLists.save('ana', family);
    await voterLists.save('ana', padel);

    await voterLists.delete('ana', family.id);

    expect(await keptBy('ana')).toEqual([{ ...padel, people: ['Marta'] }]);
    expect(await db.$count(voterListPeople)).toBe(1);
  });

  it('deletes nothing of another account, nor fails with a list that is not there', async () => {
    const family = listOf('Familia', 'Ana');
    await voterLists.save('ana', family);

    await voterLists.delete('luis', family.id);
    await voterLists.delete('luis', randomUUID());

    expect(await keptBy('ana')).toHaveLength(1);
  });

  it('keeps no list for an account that is no longer there', async () => {
    await expect(voterLists.save('eva', listOf('Familia', 'Ana'))).rejects.toThrow(
      'The account of the session no longer exists',
    );
    expect(await db.$count(listsTable)).toBe(0);
  });
});
