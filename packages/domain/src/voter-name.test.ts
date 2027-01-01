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

  it('puts numbers by their value', () => {
    expect(['Ana (10)', 'Ana (2)', 'Ana'].sort(compareNames)).toEqual([
      'Ana',
      'Ana (2)',
      'Ana (10)',
    ]);
  });
});
