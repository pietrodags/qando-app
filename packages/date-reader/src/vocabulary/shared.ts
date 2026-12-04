import type { Language } from './term.js';

export const shared: Language = {
  words: [
    [{ t: 'AND' }, '&|+'],
    [{ t: 'AT' }, '@'],
    [{ t: 'H' }, 'h'],
    [{ t: 'PM' }, 'pm|p m'],
    [{ t: 'AM' }, 'am|a m'],
    [{ t: 'FILLER' }, 'ok|okay'],
  ],
  notTypos: [],
  shorthand: [],
  edits: {},
};
