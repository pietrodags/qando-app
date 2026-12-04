import { known } from './known.js';
import { nearlyEqual, plain, tokenize, type Token, type TokenType } from './tokenizer.js';
import type { Half } from './reading.js';
import type { Term } from './vocabulary/term.js';
import { editWords, vocabulary } from './vocabulary/vocabulary.js';

const once = <T>(build: () => T): (() => T) => {
  let built: { readonly value: T } | undefined;
  return () => (built ??= { value: build() }).value;
};

const isOneOf = (type: TokenType | undefined, types: readonly TokenType[]): boolean =>
  type !== undefined && types.includes(type);

const wordsOf = (text: string): string[] => plain(text).match(/[a-z]+/g) ?? [];

const numberOf = (term: Term | undefined): number | undefined => {
  if (term?.t === 'NUM' && !term.weak) return term.v;
  if (term?.t === 'ORD' && known(term.v) > 0) return term.v;
  return undefined;
};

const minutes = once(() => new Map(editWords().minutes));
const numberSaid = (phrase: string): number | undefined =>
  minutes().get(phrase) ?? numberOf(vocabulary().get(phrase));

/** "media" of "y media": alone it says no number. */
const minuteWords = once(
  () => new Set([...minutes().keys()].map((phrase) => known(phrase.split(' ').at(-1)))),
);
const numberWords = once(() =>
  [...new Set([...vocabulary().keys(), ...minuteWords()])].filter(
    (word) => !word.includes(' ') && (numberSaid(word) !== undefined || minuteWords().has(word)),
  ),
);
const readAsNumbers = once(() => new Map(editWords().readAsNumbers));

const longestFirst = (a: string, b: string): number => b.length - a.length;

/**
 * The original's words with the number words a person reads in them put right (mistyped, glued,
 * split), so the editor's right fix does not look like a new number. A number in the result is a
 * word read as one where it stands (`readAsNumbers`).
 */
function asPersonReads(words: readonly string[]): (string | number)[] {
  return words.flatMap((word, at): (string | number)[] => {
    const read = readAsNumbers().get(`${words[at - 1] ?? ''} ${word}`) ?? readAsNumbers().get(word);
    if (read !== undefined) return [read];
    if (vocabulary().has(word) || minuteWords().has(word)) return [word];
    if (word.length >= 4) {
      const near = numberWords().filter(
        (number) => number.length >= 4 && nearlyEqual(word, number),
      );
      if (near.length === 1) return near;
    }
    const glued = numberWords()
      .filter((number) => number.length >= 3 && (word.startsWith(number) || word.endsWith(number)))
      .sort(longestFirst)[0];
    if (glued !== undefined) {
      return word.startsWith(glued)
        ? [glued, word.slice(glued.length)]
        : [word.slice(0, -glued.length), glued];
    }
    const inside =
      word.length >= 8
        ? numberWords()
            .filter((number) => number.length >= 4 && word.includes(number))
            .sort(longestFirst)[0]
        : undefined;
    if (inside === undefined) return [word];
    const where = word.indexOf(inside);
    return [word.slice(0, where), inside, word.slice(where + inside.length)];
  });
}

/** The numbers a phrase writes, in figures or in words, each with how many times. */
function numbersOf(text: string, asPersonReadsIt = false): Map<number, number> {
  // the "2" of "2nite" is part of a word of the vocabulary, no number
  const found = [...plain(text).matchAll(/(\d+)[a-z]*/g)]
    .filter(([figure]) => !vocabulary().has(figure))
    .map(([, digits]) => Number(digits));
  const words = asPersonReadsIt ? asPersonReads(wordsOf(text)) : wordsOf(text);
  const spoken: { value: number; end: number; minutes: boolean }[] = [];
  for (let at = 0; at < words.length;) {
    let taken = 1;
    for (let size = Math.min(3, words.length - at); size >= 1; size--) {
      const word = words[at];
      const phrase = words.slice(at, at + size).join(' ');
      const value = size === 1 && typeof word === 'number' ? word : numberSaid(phrase);
      if (value === undefined) continue;
      const tens = spoken.at(-1);
      const before = words[at - 1];
      const joins = (list: readonly string[]) =>
        typeof before === 'string' && list.includes(before);
      // "half seven" is 7:30, never 37
      const units = tens !== undefined && !tens.minutes && value < 10;
      const joined =
        units &&
        tens.value >= 20 &&
        tens.value % 10 === 0 &&
        (tens.end === at || (tens.end === at - 1 && joins(editWords().joinsTens)));
      const splitTen =
        asPersonReadsIt &&
        units &&
        tens.value === 10 &&
        tens.end === at - 1 &&
        joins(editWords().joinsTen);
      if (splitTen) found.push(10 + value);
      if (joined) tens.value += value;
      else spoken.push({ value, end: at + size, minutes: minutes().has(phrase) });
      taken = size;
      break;
    }
    at += taken;
  }
  const counts = new Map<number, number>();
  for (const value of [...found, ...spoken.map((number) => number.value)]) {
    // "00" minutes are no number
    if (value !== 0) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

/** Word by word: a meal word counts inside a longer phrase too ("después de cenar"). */
const mealWords = (text: string): Term[] =>
  wordsOf(text)
    .map((word) => vocabulary().get(word))
    .filter((term) => term !== undefined)
    .filter((term) => term.t === 'FILLER' && term.half !== undefined);

const mealsOf = (text: string): Set<string> =>
  new Set(mealWords(text).map((term) => `${String(term.half)}:${String(term.hours ?? '')}`));

function monthsOf(text: string): Set<number> {
  const named = text.split(/[^\p{L}]+/u).flatMap((word) => {
    const term = vocabulary().get(plain(word));
    const month = term?.t === 'MO' && !(term.capital && word === word.toLowerCase());
    return month ? [known(term.v)] : [];
  });
  const inFigures = tokenize(text).flatMap((token) =>
    token.t === 'DMY' ? [known(token.month)] : [],
  );
  return new Set([...named, ...inFigures]);
}

const termsOf = (type: TokenType, shortest: number) =>
  once(() =>
    [...vocabulary()].filter(
      ([key, term]) => term.t === type && !key.includes(' ') && key.length >= shortest,
    ),
  );
const monthWords = termsOf('MO', 1);
const weekdayWords = termsOf('WD', 3);

/** No word the vocabulary uses, alone or inside a phrase, is read as a typo of another. */
const vocabularyWords = once(
  () => new Set([...vocabulary().keys()].flatMap((phrase) => phrase.split(' '))),
);

const besideMonthAlone = (type: TokenType | undefined): boolean =>
  type === undefined || isOneOf(type, ['COMMA', 'OR', 'AND']);

/** The months the original uses as a month: a word that only looks like one names none. */
function monthsRead(original: string): Set<number> {
  const tokens = tokenize(original);
  const type = (k: number) => tokens[k]?.t;
  const named = new Set<number>();
  tokens.forEach((token, k) => {
    if (token.t === 'DMY') named.add(known(token.month));
    const used =
      isOneOf(type(k - 1), ['DE', 'DEL', 'IN', 'ART', 'NUM', 'ORDSUF', 'NEXT']) ||
      isOneOf(type(k + 1), ['NUM', 'DMY', 'DE', 'DEL', 'NEXTYEAR']) ||
      tokens[k + 1]?.colon === true;
    const written = plain(original.slice(token.start, token.end));
    const alone = besideMonthAlone(type(k - 1)) && besideMonthAlone(type(k + 1));
    // a month word under four letters may be another word ("jo dic dimarts 23", Catalan for "I
    // say"), and so may one the tokenizer reads as a month by a typo
    const itself = vocabulary().get(written)?.t === 'MO' && (written.length >= 4 || alone);
    if (token.t === 'MO' && (itself || used)) named.add(known(token.v));
  });
  for (const word of wordsOf(original)) {
    for (const [key, term] of monthWords()) {
      if (editWords().gluedBeforeMonth.some((before) => word === before + key)) {
        named.add(known(term.v));
      }
    }
  }
  return named;
}

/** Of two months or more one may go, as a day or a correction may. */
function keepsOnlyMonth(original: string, edited: string): boolean {
  const [only, ...others] = monthsRead(original);
  return only === undefined || others.length > 0 || monthsOf(edited).has(only);
}

function readsMonth(original: string, month: number): boolean {
  // a feast has its month ("San Juan" is in June)
  if (tokenize(original).some((token) => token.month === month)) return true;
  const names = monthWords()
    .filter(([, term]) => term.v === month)
    .map(([key]) => key);
  return wordsOf(original).some(
    (word) => !vocabularyWords().has(word) && names.some((key) => nearly(word, key)),
  );
}

function namesNoNewMonth(original: string, edited: string): boolean {
  const named = new Set([...monthsOf(original), ...monthsRead(original)]);
  return [...monthsOf(edited)].every((month) => named.has(month) || readsMonth(original, month));
}

const weekdaysOf = (text: string): number[] =>
  wordsOf(text).flatMap((word) => {
    const term = vocabulary().get(word);
    return term?.t === 'WD' || term?.t === 'WDABBR' ? [known(term.v)] : [];
  });

/** The letters changed, added, dropped or swapped side by side between two words. */
function typos(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (__, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  const at = (i: number, j: number) => known(d[i]?.[j]);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      let least = Math.min(
        at(i - 1, j) + 1,
        at(i, j - 1) + 1,
        at(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        least = Math.min(least, at(i - 2, j - 2) + 1);
      }
      known(d[i])[j] = least;
    }
  }
  return at(a.length, b.length);
}

const nearly = (word: string, other: string): boolean =>
  word.length >= 4 &&
  other.length >= 4 &&
  typos(word, other) <= (word.length >= 5 && other.length >= 6 ? 2 : 1);

const gluedTo = (word: string, other: string): boolean =>
  word.length > other.length && (word.startsWith(other) || word.endsWith(other));

/** "dmg" for "domingo", "dsbte" for "dissabte". */
function shortFor(word: string, weekday: string): boolean {
  if (!weekday.startsWith(word.charAt(0))) return false;
  let at = 0;
  for (const letter of word) {
    at = weekday.indexOf(letter, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

function readsWeekday(original: string, day: number): boolean {
  const words = wordsOf(original);
  // "sá bado"
  const splitInTwo = words.slice(1).map((word, at) => `${known(words[at])}${word}`);
  // a weekday rightly written is that weekday, no typo of another ("Monday" is no "Sunday")
  const misspelt = words.filter((word) => vocabulary().get(word)?.t !== 'WD');
  const names = weekdayWords()
    .filter(([, term]) => known(term.v) === day)
    .map(([key]) => key);
  const written = [...misspelt, ...splitInTwo].some((word) =>
    names.some((key) => {
      const short = word.length >= 3 && !vocabulary().has(word) && shortFor(word, key);
      return nearly(word, key) || gluedTo(word, key) || short;
    }),
  );
  if (written) return true;
  // a weekend names its two days only with them said one by one ("next weekend, either day")
  const tokens = tokenize(original);
  return (
    (day === 6 || day === 0) &&
    tokens.some((token) => isOneOf(token.t, ['WEEKEND', 'WEEKENDPL'])) &&
    tokens.some((token) => isOneOf(token.t, ['DAY', 'DAYS', 'EACH']))
  );
}

function namesNoNewWeekday(original: string, edited: string): boolean {
  const named = new Set(weekdaysOf(original));
  return weekdaysOf(edited).every((day) => named.has(day) || readsWeekday(original, day));
}

const daysFromToday = (tokens: readonly Token[]): Set<TokenType> =>
  new Set(
    tokens
      .map((token) => token.t)
      .filter((type) => isOneOf(type, ['TODAY', 'TOMORROW', 'DAYAFTER'])),
  );

/** The original with the day words a person reads in it written out ("mñn", "pasadomañana"). */
const dayWordsWrittenOut = (original: string): string =>
  original.replace(/[\p{L}\p{M}]+/gu, (written) => {
    const word = plain(written);
    if (vocabularyWords().has(word)) return written;
    const days = editWords().dayWords;
    const short = days.find(([, ...forms]) => forms.includes(word));
    if (short) return short[0];
    // the nearest by typos: "pasat" is "passat", not "pasado"
    const [nearest] = days
      .map(([day]) => ({ day, apart: typos(word, day) }))
      .filter(({ day }) => nearly(word, day))
      .sort((a, b) => a.apart - b.apart);
    if (nearest) return nearest.day;
    const [glued] = days
      .flatMap(([day, ...forms]) => [day, ...forms].map((form) => ({ day, form })))
      .filter(({ form }) => form.length >= 4 && gluedTo(word, form))
      .sort((a, b) => b.form.length - a.form.length);
    if (!glued) return written;
    return word.startsWith(glued.form)
      ? `${glued.day} ${word.slice(glued.form.length)}`
      : `${word.slice(0, -glued.form.length)} ${glued.day}`;
  });

function readsDaysFromToday(original: string): Set<TokenType> {
  const text = dayWordsWrittenOut(original);
  const tokens = tokenize(text);
  const named = daysFromToday(tokens);
  const tomorrow = tokens.findIndex((token) => token.t === 'TOMORROW');
  if (tomorrow < 0) return named;
  // not the "pasado" of "el viernes pasado"
  const afterAlone = tokens
    .slice(tomorrow)
    .some(
      (token, k, fromTomorrow) =>
        editWords().dayAfterAlone.includes(plain(text.slice(token.start, token.end))) &&
        !saysDate(known(fromTomorrow[k - 1]).t),
    );
  return afterAlone ? named.add('DAYAFTER') : named;
}

function namesNoNewDayFromToday(original: string, edited: string): boolean {
  const named = readsDaysFromToday(original);
  return [...daysFromToday(tokenize(edited))].every((day) => named.has(day));
}

const HOUR_TAIL = ['H', 'PM', 'AM', 'MIN', 'ABOUT', 'QUARTS'] as const;

const hourAt = (tokens: readonly Token[], k: number): boolean =>
  isOneOf(tokens[k - 1]?.t, ['AT', 'ATFROM']) ||
  isOneOf(tokens[k + 1]?.t, HOUR_TAIL) ||
  tokens[k - 1]?.hours === true;

type Role = 'day' | 'hour';

/** The numbers a phrase says as a day of the month or an hour; one in the noise is neither. */
function datedNumbers(text: string): { value: number; role: Role }[] {
  const tokens = tokenize(text);
  const type = (k: number) => tokens[k]?.t;
  const roles = new Map<number, Role | null>();
  const roleAt = (k: number): Role | null => {
    if (type(k) === 'TIME') return 'hour';
    if (type(k) === 'DMY') return 'day';
    if (hourAt(tokens, k) || tokens[k + 1]?.clock === true) return 'hour';
    const day =
      isOneOf(type(k + 1), ['MO', 'ORDSUF']) ||
      (type(k + 1) === 'DE' && type(k + 2) === 'MO') ||
      isOneOf(type(k - 1), [
        'WD',
        'ART',
        'DAY',
        'DEL',
        'AL',
        'FROM',
        'TO',
        'UNTIL',
        'BETWEEN',
        'BEFORE',
        'EXCEPT',
        'MO',
      ]);
    if (day) return 'day';
    // "5, 12 y 19 de diciembre": what the number before it in the list is
    return isOneOf(type(k - 1), ['COMMA', 'AND', 'OR']) ? (roles.get(k - 2) ?? null) : null;
  };
  tokens.forEach((token, k) => {
    const number = (token.t === 'NUM' && !token.weak) || token.t === 'TIME' || token.t === 'DMY';
    if (number) roles.set(k, roleAt(k));
  });
  // "de 18 a 20h": the start of a range is what its end is
  for (const [k, role] of roles) {
    const end = roles.get(k + 2);
    if (!role && end && isOneOf(type(k + 1), ['A', 'AL', 'TO', 'DASH', 'UNTIL'])) {
      roles.set(k, end);
    }
  }
  const found = [...roles].flatMap(([k, role]) => {
    const token = known(tokens[k]);
    const value = token.t === 'TIME' ? token.h : token.t === 'DMY' ? token.day : token.v;
    return role ? [{ value: known(value), role }] : [];
  });
  // "el primer sábado de julio" says a day, of number 0
  const nth = tokens.some(
    (token, k) => token.t === 'ORD' && isOneOf(type(k + 1), ['WD', 'WEEKEND']),
  );
  return nth ? [...found, { value: 0, role: 'day' }] : found;
}

/**
 * An edit that drops a day of the month or an hour still says one of that kind, as a correction
 * does ("el miércoles 17, digo el 18" → "el jueves 18").
 */
function keepsDatedNumbers(original: string, edited: string): boolean {
  const written = numbersOf(edited);
  const before = datedNumbers(original).filter((number) => number.value !== 0);
  const after = new Set(datedNumbers(edited).map((number) => number.role));
  const times = (value: number) => before.filter((number) => number.value === value).length;
  return before
    .filter(({ value }) => (written.get(value) ?? 0) < times(value))
    .every(({ role }) => after.has(role));
}

/** Order is meaning: "el sábado o el viernes 26" is not "el viernes 26 o el sábado". */
function keepsOrder(original: string, edited: string): boolean {
  const before = weekdaysOf(original);
  let at = 0;
  for (const day of weekdaysOf(edited).filter((value) => before.includes(value))) {
    while (at < before.length && before[at] !== day) at++;
    if (at === before.length) return false;
    at++;
  }
  return true;
}

const saysDate = (type: TokenType | undefined): boolean =>
  isOneOf(type, [
    'WD',
    'WEEKEND',
    'WEEKENDPL',
    'WEEK',
    'WEEKS',
    'MONTH',
    'MO',
    'NUM',
    'ORD',
    'DMY',
    'TIME',
    'TODAY',
    'TOMORROW',
    'DAYAFTER',
    'DAY',
    'DAYS',
    'HOLIDAY',
    'VAGUE',
  ]);
/** Too wide to tell one date from another ("el día", "la semana", "por la tarde"). */
const wideDate = (type: TokenType | undefined): boolean =>
  isOneOf(type, ['DAY', 'DAYS', 'WEEK', 'WEEKS', 'MONTH', 'VAGUE']);

const OPENS_RANGE = ['FROM', 'UNTIL', 'BETWEEN'] as const;
const JOINS_RANGE = ['A', 'AL', 'TO', 'DASH'] as const;
/** Marks a date as a range: a list of its ends is another date. */
const RANGE = 'RANGE';

const aroundDate = (type: TokenType | undefined): boolean =>
  isOneOf(type, [
    ...['ART', 'ARTPL', 'DE', 'DEL', 'AT', 'ATFROM', 'THIS', 'ORDSUF'],
    ...OPENS_RANGE,
    ...JOINS_RANGE,
    ...HOUR_TAIL,
  ] as const);

/** A date token's marks ("WD:5", "N:24") and whether they tell one date `apart` from another. */
function dateMark(tokens: readonly Token[], k: number): { marks: string[]; apart: boolean } {
  const token = known(tokens[k]);
  switch (token.t) {
    case 'TIME':
      return { marks: [`N:${String(token.h)}`], apart: false };
    case 'DMY':
      // as the two words of "3 de julio"
      return { marks: [`N:${String(token.day)}`, `MO:${String(token.month)}`], apart: true };
    case 'NUM':
      return { marks: [`N:${String(token.v)}`], apart: !hourAt(tokens, k) };
    case 'WEEKEND':
    case 'WEEKENDPL':
      return { marks: ['WEEKEND'], apart: true };
    default:
      return {
        marks: [`${token.t}:${String(token.v ?? token.half)}`],
        apart: !wideDate(token.t),
      };
  }
}

function saysRange(tokens: readonly Token[], places: readonly number[]): boolean {
  const type = (k: number) => (places.includes(k) ? known(tokens[k]).t : undefined);
  const end = (k: number, step: 1 | -1): boolean => {
    let j = k + step;
    while (aroundDate(type(j))) j += step;
    // a wide word is no end: "el viernes al mediodía" is one day
    return saysDate(type(j)) && !wideDate(type(j));
  };
  return places.some(
    (k) =>
      (isOneOf(type(k), OPENS_RANGE) && end(k, 1)) ||
      (isOneOf(type(k), JOINS_RANGE) && end(k, -1) && end(k, 1)),
  );
}

function dateOf(tokens: readonly Token[], places: readonly number[]): string[] {
  const marks = places.filter((k) => saysDate(known(tokens[k]).t)).map((k) => dateMark(tokens, k));
  const days = marks.filter((found) => found.apart);
  const said = (days.length > 0 ? days : marks).flatMap((found) => found.marks);
  return saysRange(tokens, places) ? [...said, RANGE] : said;
}

const cannot = once(() => new RegExp(`\\b(?:${editWords().cannot.join('|')})\\b`, 'g'));

/** The date negations of a phrase, each as the marks of the date it rules out. */
function negationsOf(text: string): string[][] {
  const tokens = tokenize(text);
  const type = (k: number) => tokens[k]?.t;
  const written = (k: number) => {
    const token = tokens[k];
    return token ? plain(text.slice(token.start, token.end)) : '';
  };
  const before = (k: number) => {
    const run = [];
    for (let j = k - 1; saysDate(type(j)) || aroundDate(type(j)); j--) run.push(j);
    return run;
  };
  const after = (k: number) => {
    const run = [];
    for (
      let j = k + 1;
      saysDate(type(j)) || aroundDate(type(j)) || isOneOf(type(j), ['AND', 'OR']);
      j++
    ) {
      run.push(j);
    }
    return run;
  };
  const found: string[][] = [];
  // a "no" follows a date across the tail of its hour too ("el viernes a las 8pm no puedo")
  const followsDate = (k: number) => {
    let j = k - 1;
    while (isOneOf(type(j), HOUR_TAIL)) j--;
    return saysDate(type(j));
  };
  tokens.forEach((token, k) => {
    const afterDate = followsDate(k);
    const corrects = type(k + 1) === 'COMMA' || editWords().correcting.includes(written(k + 1));
    if (token.t === 'EXCEPT') found.push(dateOf(tokens, after(k)));
    else if (token.t === 'NEG' && afterDate && !corrects) found.push(dateOf(tokens, before(k)));
    else if (editWords().nor.includes(written(k)) && afterDate) {
      found.push(dateOf(tokens, before(k)));
    }
  });
  // "can't" denies the dates of its clause, from comma to comma
  const commas = tokens.flatMap((token, k) => (token.t === 'COMMA' ? [k] : []));
  for (const match of text.toLowerCase().replace(/['’]/g, ' ').matchAll(cannot())) {
    const next = tokens.findIndex((token) => token.start >= match.index);
    const at = next < 0 ? tokens.length : next;
    const from = commas.findLast((k) => k < at) ?? -1;
    const to = commas.find((k) => k >= at) ?? tokens.length;
    found.push(
      dateOf(
        tokens,
        tokens.flatMap((_, k) => (k > from && k < to ? [k] : [])),
      ),
    );
  }
  return found;
}

function datesSaid(text: string): Set<string> {
  const tokens = tokenize(text);
  const places = [...tokens.keys()].filter((k) => saysDate(known(tokens[k]).t));
  return new Set([
    ...places.flatMap((k) => dateMark(tokens, k).marks),
    ...[...numbersOf(text).keys()].map((value) => `N:${String(value)}`),
  ]);
}

const saysSpan = (text: string): boolean =>
  tokenize(text).some((token) => isOneOf(token.t, ['ANY', 'EVERY'])) ||
  wordsOf(text).some((word) => editWords().spans.includes(word));

const isMonth = (mark: string): boolean => mark.startsWith('MO:');

const endsOf = (date: readonly string[]): string[] => date.filter((mark) => mark !== RANGE);

/**
 * A date negation may go only with the date it rules out ("mañana no puedo, … el jueves" → "el
 * jueves"). While the edit says that date, or covers it with a span, one negation of the edit
 * holds every mark of it that stays, a range still a range.
 */
function keepsNegations(original: string, edited: string): boolean {
  const said = datesSaid(edited);
  const covered = saysSpan(edited);
  const left = negationsOf(edited);
  return negationsOf(original).every((date) => {
    const stays = endsOf(covered ? date : date.filter((mark) => said.has(mark)));
    // a day is gone with its number or its weekday, though its month stays with another day
    // ("el 3/7 no puedo, el 4/7 sí" → "el 4/7")
    const onlyItsMonth = stays.every(isMonth) && !endsOf(date).every(isMonth);
    if (date.length > 0 && (stays.length === 0 || onlyItsMonth)) return true;
    return left.some(
      (negation) =>
        negation.includes(RANGE) === date.includes(RANGE) &&
        stays.every((mark) => negation.includes(mark)),
    );
  });
}

function periodsOf(text: string): Set<string> {
  const tokens = tokenize(text);
  const offset = (token: Token | undefined): number | undefined => {
    switch (token?.t) {
      case 'THIS':
        return 0;
      case 'NEXT':
        return 1;
      case 'PAST':
        return -1;
      case 'AFTERNEXT':
        return 2;
      default:
        return undefined;
    }
  };
  return new Set(
    tokens.flatMap((token, k) => {
      if (!isOneOf(token.t, ['WEEK', 'MONTH'])) return [];
      const twoBefore = tokens[k - 2]?.t === 'THIS' ? tokens[k - 2] : undefined;
      const near = [tokens[k - 1], tokens[k + 1], twoBefore]
        .map(offset)
        .find((found) => found !== undefined);
      return near === undefined ? [] : [`${token.t} ${String(near)}`];
    }),
  );
}

function daysAllNumbered(text: string): boolean {
  const tokens = tokenize(text);
  const type = (k: number) => tokens[k]?.t;
  const day = (k: number) => {
    const token = tokens[k];
    return (token?.t === 'NUM' && !token.weak) || token?.t === 'DMY';
  };
  const numbered = (k: number) =>
    day(k + 1) || day(k - 1) || (isOneOf(type(k + 1), ['ART', 'COMMA', 'MO']) && day(k + 2));
  if (!datedNumbers(text).some(({ value, role }) => role === 'day' && value !== 0)) return false;
  return tokens.every(
    (token, k) =>
      !isOneOf(token.t, ['WEEKEND', 'WEEKENDPL', 'WORKDAYS', 'ANY', 'EVERY', 'DAY', 'DAYS']) &&
      (token.t !== 'WD' || numbered(k)),
  );
}

/** A week reference may go when every day left has its number: it no longer frames any. */
function keepsPeriods(original: string, edited: string): boolean {
  const periods = periodsOf(edited);
  const lost = [...periodsOf(original)].filter((period) => !periods.has(period));
  return (
    lost.length === 0 ||
    (lost.every((period) => period.startsWith('WEEK ')) && daysAllNumbered(edited))
  );
}

const halfOf = (token: Token): Half | undefined =>
  token.t === 'AM' || token.t === 'PM' ? token.t : (token.half ?? token.meal);

const halvesOf = (text: string): Set<Half> =>
  new Set(
    [...tokenize(text).map(halfOf), ...mealWords(text).map((term) => term.half)].filter(
      (half) => half !== undefined,
    ),
  );

/** A half word said as something else: "mañana" as tomorrow, the "eve" of "Christmas Eve". */
const saidOtherwise = (text: string, half: Half, forms: readonly string[]): number =>
  tokenize(text)
    .filter((token) => halfOf(token) !== half)
    .flatMap((token) => wordsOf(text.slice(token.start, token.end)))
    .filter((word) => forms.includes(word)).length;

function readsHalf(original: string, edited: string, half: Half): boolean {
  if (halvesOf(numbersApart(original)).has(half)) return true;
  const words = wordsOf(original);
  return halfWordsOf(half).some((forms) => timesRead(words, edited, half, forms) > 0);
}

/** "sixpm" is "six pm". */
const numbersApart = (text: string): string =>
  text.replace(/\p{L}+/gu, (word) => asPersonReads([plain(word)]).join(' '));

const halfWordsOf = (half: Half): [string, ...string[]][] =>
  editWords()
    .halfWords.filter(([itsHalf]) => itsHalf === half)
    .map(([, ...forms]) => forms);

/**
 * How many times the original's words say a half word as a person reads them ("noxe", "mañna",
 * "porlatarde", "medio dia"). `taken`: the places the lookalikes of another half word hold.
 */
function timesRead(
  words: readonly string[],
  edited: string,
  half: Half,
  forms: readonly [string, ...string[]],
  taken = new Set<number>(),
): number {
  const [halfWord] = forms;
  const looksLikeIt = (word: string) =>
    !vocabularyWords().has(word) &&
    (nearly(word, halfWord) || (halfWord.length >= 5 && gluedTo(word, halfWord)));
  const lookalikes = words.flatMap((word, at) =>
    !forms.includes(word) && looksLikeIt(word) && !taken.has(at) ? [at] : [],
  );
  lookalikes.forEach((at) => taken.add(at));
  const written =
    words.filter((word) => forms.includes(word)).length +
    lookalikes.length +
    words.slice(1).filter((word, at) => `${known(words[at])}${word}` === halfWord).length;
  const asSomethingElse = words.filter(
    (word) => forms.includes(word) && vocabulary().has(word),
  ).length;
  // a word the vocabulary reads alone as something else is that ("mañana" is tomorrow): the
  // original must write the half word more times than that
  if (written <= asSomethingElse) return 0;
  // a word of the original stands for one word of the edit: the "mñn" the edit keeps as tomorrow
  // is not its morning too ("mñn a las 8" → "mañana a las 8 de la mañana" is discarded)
  return Math.max(0, written - saidOtherwise(edited, half, forms));
}

const startsPart = (type: TokenType): boolean =>
  isOneOf(type, [
    ...['AND', 'OR', 'COMMA', 'WD', 'WDABBR', 'TODAY', 'TOMORROW', 'DAYAFTER'],
    ...['WEEKEND', 'WEEKENDPL', 'HOLIDAY', 'DMY'],
  ] as const);

/**
 * The hours a phrase says a half of the day of ("8pm": "8"), and "" when it says it of no hour
 * ("por la tarde"). A meal word is left out: it speaks for every hour of the phrase.
 */
function saidOf(phrase: string, half: Half): Set<string> {
  const tokens = tokenize(phrase);
  const found = new Set<string>();
  let hour = '';
  tokens.forEach((token, k) => {
    if (startsPart(token.t)) hour = '';
    else if (token.t === 'TIME') hour = String(token.h);
    else if (token.t === 'NUM' && hourAt(tokens, k)) hour = String(token.v);
    if (token.t !== 'FILLER' && (token.t === half || token.half === half)) found.add(hour);
  });
  return found;
}

function timesSettled(original: string, edited: string, half: Half): number {
  const tokens = tokenize(original);
  // a meal word settles it for every hour ("cena el viernes a las 9 o el sábado a las 10")
  if (mealWords(original).some((term) => term.half === half)) return Infinity;
  if (tokens.some((token) => token.meal === half)) return Infinity;
  const settles = (token: Token) => token.t === half || token.half === half;
  // blanked: a word the tokenizer reads is not counted again as a lookalike ("trde")
  const outside = wordsOf(
    tokens
      .filter(settles)
      .reduce(
        (text, token) =>
          text.slice(0, token.start) + ' '.repeat(token.end - token.start) + text.slice(token.end),
        original,
      ),
  );
  const taken = new Set<number>();
  const read = halfWordsOf(half).reduce(
    (sum, forms) => sum + timesRead(outside, edited, half, forms, taken),
    0,
  );
  const apart = tokenize(numbersApart(original)).filter(settles).length;
  return Math.max(tokens.filter(settles).length, apart) + read;
}

function keepsHalves(original: string, edited: string): boolean {
  const before = halvesOf(original);
  const after = halvesOf(edited);
  // a half may go with a corrected part, but one must stay, in any form
  if (before.size > 0 && after.size === 0) return false;
  // "Friday at 8" → "Friday at 8pm" is discarded, so the reader asks which half
  if (![...after].every((half) => before.has(half) || readsHalf(original, edited, half))) {
    return false;
  }
  // the same hour may say its half again; another hour may not take it ("el viernes por la tarde
  // y el sábado a las 8" → "… el sábado a las 8 de la tarde" is discarded)
  return (['AM', 'PM'] as const).every(
    (half) => saidOf(edited, half).size <= timesSettled(original, edited, half),
  );
}

/**
 * An hour the original says a half of takes no other in the edit, unless the original also says
 * that other half of no hour ("a las 8 de la mañana, digo de la tarde" → "a las 8 de la tarde").
 */
function keepsHourHalves(original: string, edited: string): boolean {
  return (['AM', 'PM'] as const).every((half) => {
    const was = saidOf(original, half);
    const wasOther = saidOf(original, half === 'AM' ? 'PM' : 'AM');
    return [...saidOf(edited, half)].every(
      (hour) => hour === '' || was.has(hour) || was.has('') || !wasOther.has(hour),
    );
  });
}

function addsNoNumber(original: string, edited: string): boolean {
  const before = numbersOf(original, true);
  // "a esa misma hora", "same time": each number of the original may be written once more
  const saidAgain = tokenize(original).filter((token) => token.t === 'SAMEHOUR').length;
  return [...numbersOf(edited)].every(([value, times]) => {
    const written = before.get(value) ?? 0;
    return times <= written + (written > 0 ? saidAgain : 0);
  });
}

function keepsMeals(original: string, edited: string): boolean {
  const meals = mealsOf(edited);
  return [...mealsOf(original)].every((meal) => meals.has(meal));
}

/**
 * Whether a copy-edited phrase still says when as the original does; if not, the edit may read as
 * other dates or times and must be discarded. It judges how the two phrases are written, never
 * the dates they give: it needs no "today".
 */
export function keepsWhen(original: string, edited: string): boolean {
  return (
    keepsOrder(original, edited) &&
    namesNoNewWeekday(original, edited) &&
    keepsDatedNumbers(original, edited) &&
    keepsOnlyMonth(original, edited) &&
    namesNoNewMonth(original, edited) &&
    namesNoNewDayFromToday(original, edited) &&
    keepsNegations(original, edited) &&
    keepsPeriods(original, edited) &&
    keepsHalves(original, edited) &&
    keepsHourHalves(original, edited) &&
    addsNoNumber(original, edited) &&
    keepsMeals(original, edited)
  );
}
