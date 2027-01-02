import { describe, expect, it } from 'vitest';
import {
  MAX_LIST_PEOPLE,
  newcomersTo,
  validateVoterList,
  VOTER_LIST_NAME_MAX_LENGTH,
  type VoterListInput,
} from './voter-list.js';

const people = (...names: string[]) => names.map((name) => ({ name }));
const family: VoterListInput = { name: 'Familia', people: people('Ana', 'Hugo', 'Luis') };

const listOf = (input: VoterListInput) => validateVoterList(input).list;
const problemsOf = (input: VoterListInput) => validateVoterList(input).problems;

describe('validateVoterList', () => {
  it('accepts a list with its name and its people', () => {
    expect(validateVoterList(family)).toEqual({ list: family, problems: [] });
  });

  it('trims the name of the list and those of its people', () => {
    expect(listOf({ name: '  Equipo de pádel ', people: people(' Ana ', 'Hugo\n') })).toEqual({
      name: 'Equipo de pádel',
      people: people('Ana', 'Hugo'),
    });
  });

  it('keeps nothing else that comes with a person', () => {
    const ana = { name: 'Ana', age: 7 };

    expect(listOf({ name: 'Familia', people: [ana] }).people).toEqual([{ name: 'Ana' }]);
  });

  describe('a person written more than once', () => {
    it('counts once, as first written', () => {
      const pasted = people('Ana', 'Luis García', 'ana', 'LUIS  garcía ', 'José', 'Jose\u0301');

      expect(listOf({ name: 'Familia', people: pasted }).people).toEqual(
        people('Ana', 'Luis García', 'José'),
      );
    });

    it('counts once also while the list has problems, for the page to say how many there are', () => {
      const typed = { name: ' ', people: people('Ana', 'A', 'ana') };

      expect(validateVoterList(typed)).toEqual({
        list: { name: '', people: people('Ana', 'A') },
        problems: [{ code: 'LIST_NAME_MISSING' }, { code: 'NAME_TOO_SHORT', index: 1 }],
      });
    });

    it('is another person with an accent, or a surname', () => {
      const pasted = people('Jose', 'José', 'José Ruiz');

      expect(listOf({ name: 'Familia', people: pasted }).people).toEqual(pasted);
    });
  });

  describe('the name of the list', () => {
    it.each(['', '   '])('is missing when it is %j', (name) => {
      expect(problemsOf({ ...family, name })).toEqual([{ code: 'LIST_NAME_MISSING' }]);
    });

    it('takes from one character to fifty, as people see them', () => {
      expect(VOTER_LIST_NAME_MAX_LENGTH).toBe(50);
      expect(problemsOf({ ...family, name: 'A' })).toEqual([]);
      expect(problemsOf({ ...family, name: ` ${'👨‍👩‍👧'.repeat(50)} ` })).toEqual([]);
      expect(problemsOf({ ...family, name: 'x'.repeat(51) })).toEqual([
        { code: 'LIST_NAME_TOO_LONG' },
      ]);
    });
  });

  describe('its people', () => {
    it('are one at least', () => {
      expect(problemsOf({ ...family, people: [] })).toEqual([{ code: 'NO_PEOPLE' }]);
      expect(problemsOf({ ...family, people: people('Ana') })).toEqual([]);
    });

    it('are three hundred at most, each counted once', () => {
      const many = Array.from({ length: 300 }, (_, index) => ({ name: `Persona ${index}` }));

      expect(MAX_LIST_PEOPLE).toBe(300);
      expect(problemsOf({ ...family, people: [...many, ...many] })).toEqual([]);
      expect(problemsOf({ ...family, people: [...many, { name: 'Ana' }] })).toEqual([
        { code: 'TOO_MANY_PEOPLE' },
      ]);
    });

    it('have a name a voter can have: each one that is not is told by its place', () => {
      const pasted = people('Ana', 'A', 'Li', ' ', 'x'.repeat(30), 'x'.repeat(31));

      expect(problemsOf({ ...family, people: pasted })).toEqual([
        { code: 'NAME_TOO_SHORT', index: 1 },
        { code: 'NAME_TOO_SHORT', index: 3 },
        { code: 'NAME_TOO_LONG', index: 5 },
      ]);
    });

    it('tells a name that is not valid at each place it is written', () => {
      expect(problemsOf({ ...family, people: people('A', 'Ana', 'a') })).toEqual([
        { code: 'NAME_TOO_SHORT', index: 0 },
        { code: 'NAME_TOO_SHORT', index: 2 },
      ]);
    });
  });

  it('tells every problem at once, those of the list first', () => {
    expect(problemsOf({ name: ' ', people: people('Ana', 'A') })).toEqual([
      { code: 'LIST_NAME_MISSING' },
      { code: 'NAME_TOO_SHORT', index: 1 },
    ]);
    expect(problemsOf({ name: 'x'.repeat(51), people: [] })).toEqual([
      { code: 'LIST_NAME_TOO_LONG' },
      { code: 'NO_PEOPLE' },
    ]);
  });
});

describe('newcomersTo', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ name: `Persona ${index}` }));

  it('answers whoever is not on the list yet, with their names trimmed', () => {
    expect(newcomersTo(people('Ana', 'Hugo'), people(' Eva ', 'Hugo', 'Luis'))).toEqual({
      people: people('Eva', 'Luis'),
      problems: [],
    });
  });

  it('knows who is there whatever the case and the spaces of the name, on either side', () => {
    expect(
      newcomersTo(people('Luis  García'), people(' luis garcía', 'LUIS GARCÍA')).people,
    ).toEqual([]);
  });

  it('counts once whoever is written more than once, as first written', () => {
    expect(newcomersTo(people('Ana'), people('Eva', 'eva', 'EVA')).people).toEqual(people('Eva'));
  });

  it('has a problem when nobody would be on the list, and none with somebody there or coming', () => {
    expect(newcomersTo([], []).problems).toEqual([{ code: 'NO_PEOPLE' }]);
    expect(newcomersTo(people('Ana'), []).problems).toEqual([]);
    expect(newcomersTo([], people('Ana')).problems).toEqual([]);
  });

  it('has a problem when there would be more than three hundred with those already there', () => {
    expect(newcomersTo(many(299), people('Eva')).problems).toEqual([]);
    expect(newcomersTo(many(300), people('Persona 7')).problems).toEqual([]);
    expect(newcomersTo(many(300), people('Eva')).problems).toEqual([{ code: 'TOO_MANY_PEOPLE' }]);
  });

  it('tells each name a voter cannot have by its place among those sent', () => {
    expect(newcomersTo(people('Ana'), people('Eva', 'A', 'x'.repeat(31))).problems).toEqual([
      { code: 'NAME_TOO_SHORT', index: 1 },
      { code: 'NAME_TOO_LONG', index: 2 },
    ]);
  });
});
