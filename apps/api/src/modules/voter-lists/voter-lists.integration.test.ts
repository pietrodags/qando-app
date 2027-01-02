import { randomUUID } from 'node:crypto';
import type { VoterList } from '@qando/contracts/voter-lists';
import { validateVoterList } from '@qando/domain';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '../../db/database.js';
import { runMigrations } from '../../db/migrate.js';
import { users, voterListPeople, voterLists as listsTable } from '../../db/schema.js';
import { createFreshDatabase, type FreshDatabase } from '../../test/fresh-database.js';
import { waitingInTheDatabase } from '../../test/waiting-in-the-database.js';
import type { ListToSave, SavedLists, VoterLists } from './voter-lists.js';
import { createVoterLists, savedListsIn } from './voter-lists-repository.js';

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

  const listOf = (name: string, ...people: string[]): ListToSave => ({
    id: randomUUID(),
    name,
    people: people.map((person) => ({ name: person })),
  });

  const namesIn = ({ people }: Pick<VoterList, 'people'>) => people.map(({ name }) => name).sort();

  const keptBy = async (accountId: string) =>
    (await voterLists.of(accountId))
      .map((list) => ({ id: list.id, name: list.name, people: namesIn(list) }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));

  const saved = async (accountId: string, list: ListToSave, from?: string) => {
    const outcome = await voterLists.save(accountId, list, from);
    if (outcome.status !== 'saved') throw new Error(`The list was not saved: ${outcome.status}`);
    return outcome.list;
  };

  const statusOf = async (accountId: string, list: ListToSave, from?: string) =>
    (await voterLists.save(accountId, list, from)).status;

  async function during<T>(
    change: (meanwhile: VoterLists, fromAnEvent: SavedLists) => Promise<unknown>,
    asked: () => Promise<T>,
  ): Promise<T> {
    const { answer } = await db.transaction(async (tx) => {
      await change(createVoterLists(tx), savedListsIn(tx));
      const answer = asked();
      await waitingInTheDatabase(pool, 1);
      return { answer };
    });
    return answer;
  }

  it('keeps a list with its people for the account, and for no other', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const padel = listOf('Pádel', 'Marta');

    await saved('ana', family);
    await saved('ana', padel);

    expect(await keptBy('ana')).toEqual([
      { id: family.id, name: 'Familia', people: ['Ana', 'Hugo'] },
      { id: padel.id, name: 'Pádel', people: ['Marta'] },
    ]);
    expect(await keptBy('luis')).toEqual([]);
  });

  it('answers a list saved as it is read afterwards, its ID written in any case', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');

    const answered = await saved('ana', { ...family, id: family.id.toUpperCase() });

    const [read] = await voterLists.of('ana');
    expect(answered.id).toBe(family.id);
    expect({ ...answered, people: namesIn(answered) }).toEqual({ ...read, people: namesIn(read!) });
  });

  it('keeps once a new list sent again, as when the answer was lost', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');

    const first = await saved('ana', family);

    expect((await saved('ana', family)).version).toBe(first.version);
    expect(await keptBy('ana')).toEqual([{ ...family, people: ['Ana', 'Hugo'] }]);
  });

  it('puts the whole list in place of the one the page read, and leaves the others', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const padel = listOf('Pádel', 'Hugo');
    const { version } = await saved('ana', family);
    await saved('ana', padel);

    await saved('ana', { ...listOf('La familia', 'Ana', 'Inés'), id: family.id }, version);

    expect(await keptBy('ana')).toEqual([
      { id: family.id, name: 'La familia', people: ['Ana', 'Inés'] },
      { id: padel.id, name: 'Pádel', people: ['Hugo'] },
    ]);
  });

  it('answers the lists from the oldest, so that two with one name never change places', async () => {
    const [a, b, c, d] = Array.from({ length: 4 }, () => randomUUID()).sort();
    const made = (id: string | undefined, day: number) => ({
      id: id!,
      name: 'Familia',
      ownerId: 'ana',
      createdAt: new Date(Date.UTC(2027, 0, day)),
    });

    await db.insert(listsTable).values([made(d, 1), made(c, 1), made(b, 2), made(a, 2)]);

    expect((await voterLists.of('ana')).map(({ id }) => id)).toEqual([c, d, a, b]);
  });

  describe('a list changed since the page read it', () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const withInes = { ...listOf('Familia', 'Ana', 'Hugo', 'Inés'), id: family.id };
    const withLuis = { ...listOf('Familia', 'Ana', 'Hugo', 'Luis'), id: family.id };

    it.each([
      ['somebody added', withInes],
      ['somebody taken out', { ...family, people: [{ name: 'Ana' }] }],
      ['another name', { ...family, name: 'La familia' }],
    ])('stays as it is: %s', async (_case, elsewhere) => {
      const { version } = await saved('ana', family);
      await saved('ana', elsewhere, version);

      expect(await statusOf('ana', withLuis, version)).toBe('changed');

      expect(await keptBy('ana')).toEqual([
        { id: family.id, name: elsewhere.name, people: namesIn(elsewhere) },
      ]);
    });

    it('stays as it is also for the page that made it and does not know it was kept', async () => {
      const { version } = await saved('ana', family);
      await saved('ana', withInes, version);

      expect(await statusOf('ana', family)).toBe('changed');

      expect(await keptBy('ana')).toEqual([{ ...withInes, people: namesIn(withInes) }]);
    });

    it('does not come back once deleted', async () => {
      const { version } = await saved('ana', family);
      await voterLists.delete('ana', family.id);

      expect(await statusOf('ana', withLuis, version)).toBe('changed');

      expect(await keptBy('ana')).toEqual([]);
    });

    it('does not come back either when it is being deleted', async () => {
      const { version } = await saved('ana', family);

      const saving = await during(
        (meanwhile) => meanwhile.delete('ana', family.id),
        () => statusOf('ana', withLuis, version),
      );

      expect(saving).toBe('changed');
      expect(await keptBy('ana')).toEqual([]);
    });

    it('is saved when it is what is sent, as when the answer was lost', async () => {
      const { version } = await saved('ana', family);
      await saved('ana', withLuis, version);
      const inAnotherOrder = { ...withLuis, people: withLuis.people.toReversed() };

      expect(await statusOf('ana', inAnotherOrder, version)).toBe('saved');
    });

    it('is the same one when it is back as it was', async () => {
      const first = await saved('ana', family);
      const second = await saved('ana', withInes, first.version);

      expect((await saved('ana', family, second.version)).version).toBe(first.version);
      expect(second.version).not.toBe(first.version);
    });

    it('takes one of several saves sent at once', async () => {
      const { version } = await saved('ana', family);
      const changes = Array.from({ length: 6 }, (_, index) => ({
        ...listOf(`Versión ${index}`, `Ana ${index}`, `Hugo ${index}`),
        id: family.id,
      }));

      const statuses = await Promise.all(changes.map((list) => statusOf('ana', list, version)));

      expect(statuses.filter((status) => status === 'saved')).toHaveLength(1);
      const taken = changes[statuses.indexOf('saved')]!;
      expect(await keptBy('ana')).toEqual([
        { id: family.id, name: taken.name, people: namesIn(taken) },
      ]);
    });
  });

  describe('a list of another account', () => {
    const family = listOf('Familia', 'Ana', 'Hugo');

    beforeEach(async () => {
      await saved('ana', family);
    });

    it('is neither changed nor answered', async () => {
      const [read] = await voterLists.of('ana');

      for (const from of [undefined, read!.version, 'an older one']) {
        const mine = { ...listOf('Mía', 'Luis'), id: family.id };
        expect(await voterLists.save('luis', mine, from)).toEqual({ status: 'of-another-account' });
      }

      expect(await keptBy('ana')).toEqual([{ ...family, people: ['Ana', 'Hugo'] }]);
      expect(await keptBy('luis')).toEqual([]);
    });

    it('is not said to be one too many', async () => {
      await db
        .insert(listsTable)
        .values(Array.from({ length: 50 }, () => ({ ...listOf('Lista'), ownerId: 'luis' })));

      expect(await statusOf('luis', family)).toBe('of-another-account');
    });

    it('is so from its first save, while it is being kept', async () => {
      const padel = listOf('Pádel', 'Marta');

      const saving = await during(
        (meanwhile) => meanwhile.save('ana', padel),
        () => statusOf('luis', padel),
      );

      expect(saving).toBe('of-another-account');
    });

    it('is not deleted, nor said to be', async () => {
      expect(await voterLists.delete('luis', family.id)).toBe('of-another-account');

      expect(await keptBy('ana')).toHaveLength(1);
    });
  });

  describe('with fifty lists', () => {
    const fifty = Array.from({ length: 50 }, (_, index) => listOf(`Lista ${index}`, 'Ana'));

    beforeEach(async () => {
      await db
        .insert(listsTable)
        .values(fifty.slice(1).map(({ id, name }) => ({ id, name, ownerId: 'ana' })));
      await saved('ana', fifty[0]!);
    });

    it('takes no more, whoever else keeps some', async () => {
      expect(await statusOf('ana', listOf('Otra', 'Ana'))).toBe('too-many');
      expect(await statusOf('luis', listOf('Otra', 'Ana'))).toBe('saved');
      expect(await db.$count(listsTable, eq(listsTable.ownerId, 'ana'))).toBe(50);
    });

    it('still changes those it has', async () => {
      const { version } = await saved('ana', fifty[0]!);

      expect(await statusOf('ana', { ...fifty[0]!, name: 'Familia' }, version)).toBe('saved');
    });

    it('says that one deleted elsewhere has changed, and not that it is one too many', async () => {
      const { version } = await saved('ana', fifty[0]!);
      await voterLists.delete('ana', fifty[0]!.id);
      await saved('ana', listOf('Vecinos', 'Ana'));

      expect(await statusOf('ana', { ...fifty[0]!, name: 'Familia' }, version)).toBe('changed');
    });

    it('takes one more once one is deleted, and only one of several sent at once', async () => {
      await voterLists.delete('ana', fifty[1]!.id);

      const statuses = await Promise.all(
        ['Una', 'Otra', 'Más'].map((name) => statusOf('ana', listOf(name, 'Ana'))),
      );

      expect(statuses.toSorted()).toEqual(['saved', 'too-many', 'too-many']);
    });
  });

  it('keeps a name of few characters and thousands of marks, which the rules take', async () => {
    const list = listOf('Familia', `A${marks(3000)}a`);

    expect(validateVoterList(list).problems).toEqual([]);
    expect(await statusOf('ana', list)).toBe('saved');
  });

  describe('from a change to an event', () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const joining = (...names: string[]) => names.map((name) => ({ name }));
    const join = (accountId: string | undefined, listId: string, ...names: string[]) =>
      db.transaction((tx) => savedListsIn(tx).join(accountId, listId, joining(...names)));
    const namesKept = async () => (await keptBy('ana')).map(({ people }) => people);

    beforeEach(async () => {
      await saved('ana', family);
    });

    it('a list is found by the account that keeps it, with its people', async () => {
      await saved('ana', listOf('Pádel', 'Marta'));
      const found = await savedListsIn(db).find('ana', family.id);

      expect(found && { ...found, people: namesIn(found) }).toMatchObject({
        id: family.id,
        name: 'Familia',
        people: ['Ana', 'Hugo'],
      });
      expect(await savedListsIn(db).find('luis', family.id)).toBeUndefined();
      expect(await savedListsIn(db).find('ana', randomUUID())).toBeUndefined();
      expect(await savedListsIn(db).find(undefined, family.id)).toBeUndefined();
    });

    it('whoever is not on it yet joins it, once, and it is then another version', async () => {
      const [before] = await voterLists.of('ana');
      await saved('ana', listOf('Pádel', 'Marta'));

      await join('ana', family.id, 'Eva', 'hugo', 'eva', 'Marta');

      const [after] = await voterLists.of('ana');
      expect(after!.version).not.toBe(before!.version);
      expect(await namesKept()).toEqual([['Ana', 'Eva', 'Hugo', 'Marta'], ['Marta']]);
    });

    it('nobody joins it when they are all there', async () => {
      await join('ana', family.id, 'Hugo');
      await join('ana', family.id);

      expect(await namesKept()).toEqual([['Ana', 'Hugo']]);
    });

    it('as many join it as it has room for', async () => {
      const crowd = Array.from({ length: 297 }, (_, index) => `Persona ${index}`);
      await db.insert(voterListPeople).values(crowd.map((name) => ({ listId: family.id, name })));

      await join('ana', family.id, 'Eva', 'Luis');

      const [people] = await namesKept();
      expect(people).toHaveLength(300);
      expect(people).toContain('Eva');
      await join('ana', family.id, 'Marta');
      expect((await namesKept())[0]).toHaveLength(300);
    });

    it('nobody joins the list of another account, nor one that is not there, nor without an account', async () => {
      await join('luis', family.id, 'Eva');
      await join(undefined, family.id, 'Eva');
      await join('ana', randomUUID(), 'Eva');

      expect(await namesKept()).toEqual([['Ana', 'Hugo']]);
      expect(await db.$count(voterListPeople)).toBe(2);
    });

    it('whoever joins it stays: a save sent meanwhile finds another version', async () => {
      const [read] = await voterLists.of('ana');

      const saving = await during(
        (_meanwhile, fromAnEvent) => fromAnEvent.join('ana', family.id, joining('Eva')),
        () => statusOf('ana', { ...family, name: 'Los míos' }, read!.version),
      );

      expect(saving).toBe('changed');
      expect(await keptBy('ana')).toEqual([{ ...family, people: ['Ana', 'Eva', 'Hugo'] }]);
    });

    it('whoever joins it while it is saved joins what is saved', async () => {
      const [read] = await voterLists.of('ana');

      await during(
        (meanwhile) => meanwhile.save('ana', { ...family, people: joining('Eva') }, read!.version),
        () => join('ana', family.id, 'Eva', 'Luis'),
      );

      expect(await namesKept()).toEqual([['Eva', 'Luis']]);
    });

    it('nobody joins it while it is deleted, and nothing fails', async () => {
      await during(
        (meanwhile) => meanwhile.delete('ana', family.id),
        () => join('ana', family.id, 'Eva'),
      );

      expect(await db.$count(voterListPeople)).toBe(0);
    });
  });

  it('deletes a list with its people, and no other', async () => {
    const family = listOf('Familia', 'Ana', 'Hugo');
    const padel = listOf('Pádel', 'Marta');
    await saved('ana', family);
    await saved('ana', padel);

    expect(await voterLists.delete('ana', family.id)).toBe('deleted');

    expect(await keptBy('ana')).toEqual([{ ...padel, people: ['Marta'] }]);
    expect(await db.$count(voterListPeople)).toBe(1);
  });

  it('says deleted a list that is not there, as when it is asked again', async () => {
    expect(await voterLists.delete('ana', randomUUID())).toBe('deleted');
  });

  it('keeps no list for an account that is no longer there', async () => {
    await expect(voterLists.save('eva', listOf('Familia', 'Ana'))).rejects.toThrow(
      'The account of the session no longer exists',
    );
    expect(await db.$count(listsTable)).toBe(0);
  });
});

/** In no pattern: PostgreSQL would compress one enough to fit in an index. */
function marks(count: number): string {
  let seed = 1;
  return Array.from({ length: count }, () => {
    seed = (seed * 48271) % 2147483647;
    return String.fromCodePoint(0x300 + (seed % 112));
  }).join('');
}
