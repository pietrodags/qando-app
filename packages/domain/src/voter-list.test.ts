import { describe, expect, it } from 'vitest';
import {
  MAX_LIST_PEOPLE,
  sortedByName,
  validateVoterList,
  VOTER_LIST_NAME_MAX_LENGTH,
  type VoterListInput,
} from './voter-list.js';

const people = (...names: string[]) => names.map((name) => ({ name }));
const family: VoterListInput = { name: 'Familia', people: people('Ana', 'Hugo', 'Luis') };

function listOf(input: VoterListInput) {
  const result = validateVoterList(input);
  if (result.status === 'invalid') throw new Error(JSON.stringify(result.problems));
  return result.list;
}

function problemsOf(input: VoterListInput) {
  const result = validateVoterList(input);
  return result.status === 'invalid' ? result.problems : [];
}

describe('validateVoterList', () => {
  it('accepts a list with its name and its people', () => {
    expect(validateVoterList(family)).toEqual({ status: 'valid', list: family });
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

describe('sortedByName', () => {
  it('puts names in alphabetical order, whatever their case and their accents', () => {
    const mixed = people('Óscar', 'ñandú', 'Zoe', 'ana', 'Pablo', 'Nuria', 'Álvaro', 'Hugo');

    expect(sortedByName(mixed)).toEqual(
      people('Álvaro', 'ana', 'Hugo', 'Nuria', 'ñandú', 'Óscar', 'Pablo', 'Zoe'),
    );
  });

  it('puts numbers by their value', () => {
    expect(sortedByName(people('Mesa 10', 'Mesa 2'))).toEqual(people('Mesa 2', 'Mesa 10'));
  });
});
