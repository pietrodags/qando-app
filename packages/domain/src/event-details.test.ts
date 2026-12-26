import { describe, expect, it } from 'vitest';
import {
  EVENT_TITLE_MAX_LENGTH,
  ORGANIZER_NAME_MAX_LENGTH,
  ORGANIZER_NAME_MIN_LENGTH,
  organizerNameProblem,
  titleProblem,
} from './event-details.js';

it('allows names of 2 to 30 characters and titles of 1 to 50', () => {
  expect([ORGANIZER_NAME_MIN_LENGTH, ORGANIZER_NAME_MAX_LENGTH, EVENT_TITLE_MAX_LENGTH]).toEqual([
    2, 30, 50,
  ]);
});

describe('organizerNameProblem', () => {
  it('finds none in a name of 2 to 30 characters, once trimmed', () => {
    expect(organizerNameProblem(` ${'a'.repeat(ORGANIZER_NAME_MAX_LENGTH)} `)).toBeUndefined();
    expect(organizerNameProblem('Al')).toBeUndefined();
    expect(organizerNameProblem('👨‍👩‍👧'.repeat(ORGANIZER_NAME_MAX_LENGTH))).toBeUndefined();
  });

  it.each([
    ['nothing', '', 'NAME_MISSING'],
    ['only spaces', '   ', 'NAME_MISSING'],
    ['one character', ' A ', 'NAME_TOO_SHORT'],
    ['31 characters', 'a'.repeat(ORGANIZER_NAME_MAX_LENGTH + 1), 'NAME_TOO_LONG'],
  ])('finds %s', (_, name, code) => {
    expect(organizerNameProblem(name)).toEqual({ code });
  });
});

describe('titleProblem', () => {
  it('finds none in a title of 1 to 50 characters, once trimmed', () => {
    expect(titleProblem(' C ')).toBeUndefined();
    expect(titleProblem(` ${'b'.repeat(EVENT_TITLE_MAX_LENGTH)} `)).toBeUndefined();
    expect(titleProblem('A\u0301'.repeat(EVENT_TITLE_MAX_LENGTH))).toBeUndefined();
  });

  it.each([
    ['nothing', '', 'TITLE_MISSING'],
    ['only spaces', '   ', 'TITLE_MISSING'],
    ['51 characters', 'a'.repeat(EVENT_TITLE_MAX_LENGTH + 1), 'TITLE_TOO_LONG'],
  ])('finds %s', (_, title, code) => {
    expect(titleProblem(title)).toEqual({ code });
  });
});
