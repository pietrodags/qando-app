import { describe, expect, it } from 'vitest';
import { compareNames, isValidVoterName, sameVoterName } from './voter-name.js';

describe('isValidVoterName', () => {
  it.each(['Li', '  Li  ', 'José', 'x'.repeat(30)])('accepts %j', (name) => {
    expect(isValidVoterName(name)).toBe(true);
  });

  it.each(['', 'A', '  A  ', '   ', '😀', 'x'.repeat(31)])('refuses %j', (name) => {
    expect(isValidVoterName(name)).toBe(false);
  });
});

describe('sameVoterName', () => {
  it.each([
    ['Luis', 'Luis'],
    ['Luis', '  luis '],
    ['Luis García', 'luis   GARCÍA'],
    ['José', 'Jose\u0301'],
  ])('takes %j and %j as the same voter', (stored, typed) => {
    expect(sameVoterName(stored, typed)).toBe(true);
  });

  it.each([
    ['Luis', 'Luis G.'],
    ['Luis García', 'LuisGarcía'],
    ['José', 'Jose'],
    ['María', 'Luis'],
    ['Luis', ''],
  ])('tells %j and %j apart', (stored, typed) => {
    expect(sameVoterName(stored, typed)).toBe(false);
  });
});

describe('compareNames', () => {
  it('puts names in alphabetical order, whatever their case and their accents', () => {
    const mixed = ['Óscar', 'ñandú', 'Zoe', 'ana', 'Pablo', 'Nuria', 'Álvaro', 'Hugo'];

    expect(mixed.sort(compareNames)).toEqual([
      'Álvaro',
      'ana',
      'Hugo',
      'Nuria',
      'ñandú',
      'Óscar',
      'Pablo',
      'Zoe',
    ]);
  });

  it('puts a number by its value', () => {
    expect(['Ana (10)', 'Ana (2)', 'Ana'].sort(compareNames)).toEqual([
      'Ana',
      'Ana (2)',
      'Ana (10)',
    ]);
  });

  it.each([[['Mesa 1', 'Mesa 01']], [['Mesa 01', 'Mesa 1']]])(
    'keeps one order for numbers worth the same, however they come: %j',
    (names) => {
      expect(names.sort(compareNames)).toEqual(['Mesa 01', 'Mesa 1']);
    },
  );

  it('takes no account of extra spaces, which no page shows', () => {
    expect(['Mesa  10', 'Mesa 2', 'Ana  Zapata', 'Ana Bello'].sort(compareNames)).toEqual([
      'Ana Bello',
      'Ana  Zapata',
      'Mesa 2',
      'Mesa  10',
    ]);
  });
});
