import { describe, expect, it } from 'vitest';
import { isValidVoterName, sameVoterName } from './voter-name.js';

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
