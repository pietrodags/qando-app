import { type DateSelection, NO_DATES, withTimes } from './date-selection';
import { type DayTimes, NO_TIMES } from './day-times';
import { type ColumnYears, columnWindow } from './time-columns';

/** Today in the tests: the days of 2026 are of this year. */
const TODAY = '2026-06-15';
const NO_YEARS = { start: null, end: null };

const at = (...times: string[]): DayTimes => ({
  marked: times.map((time) => ({ kind: 'single', at: time })),
  saved: [],
});

describe('the columns of the times step', () => {
  it('are one for each date of its own, with its times', () => {
    const selection = withTimes(
      { ...NO_DATES, singles: ['2026-06-20', '2026-06-21'], timed: true },
      '2026-06-21',
      at('18:00'),
    );

    expect(columnWindow(selection, 0, 4, TODAY)).toEqual({
      columns: [
        { kind: 'day', date: '2026-06-20', times: NO_TIMES, onScreen: true },
        { kind: 'day', date: '2026-06-21', times: at('18:00'), onScreen: true },
      ],
      years: NO_YEARS,
      first: 0,
      places: 1,
    });
  });

  it('are one for each range and saved range too, all by first day', () => {
    const selection: DateSelection = {
      ...NO_DATES,
      singles: ['2026-06-25', '2026-06-20'].sort(),
      ranges: [{ start: '2026-06-22', end: '2026-06-23' }],
      saved: [{ start: '2026-06-18', end: '2026-06-19' }],
    };

    expect(columnWindow(selection, 0, 4, TODAY).columns).toEqual([
      { kind: 'range', start: '2026-06-18', end: '2026-06-19', onScreen: true },
      { kind: 'day', date: '2026-06-20', times: NO_TIMES, onScreen: true },
      { kind: 'range', start: '2026-06-22', end: '2026-06-23', onScreen: true },
      { kind: 'day', date: '2026-06-25', times: NO_TIMES, onScreen: true },
    ]);
  });

  it('put a day before the ranges that start on it, the shortest range first', () => {
    const selection: DateSelection = {
      ...NO_DATES,
      singles: ['2026-06-20'],
      ranges: [{ start: '2026-06-20', end: '2026-06-25' }],
      saved: [
        { start: '2026-06-20', end: '2026-06-22' },
        { start: '2026-06-20', end: '2026-06-28' },
      ],
    };

    expect(columnWindow(selection, 0, 4, TODAY).columns).toEqual([
      { kind: 'day', date: '2026-06-20', times: NO_TIMES, onScreen: true },
      { kind: 'range', start: '2026-06-20', end: '2026-06-22', onScreen: true },
      { kind: 'range', start: '2026-06-20', end: '2026-06-25', onScreen: true },
      { kind: 'range', start: '2026-06-20', end: '2026-06-28', onScreen: true },
    ]);
  });

  describe('on screen', () => {
    const singles = ['20', '21', '22', '23', '24', '25', '26'].map((day) => `2026-06-${day}`);
    const week: DateSelection = { ...NO_DATES, singles };
    /** The days of the columns on screen. */
    const days = (first: number, visible: number): string[] =>
      columnWindow(week, first, visible, TODAY)
        .columns.filter((column) => column.onScreen)
        .map((column) => (column.kind === 'day' ? column.date.slice(8) : ''));

    it('are told from the ones off screen, which are given too, all in order', () => {
      const columns = columnWindow(week, 2, 3, TODAY).columns;

      expect(columns.map((column) => column.kind === 'day' && column.date)).toEqual(singles);
      expect(columns.map((column) => column.onScreen)).toEqual([
        false,
        false,
        true,
        true,
        true,
        false,
        false,
      ]);
    });

    it('are as many as fit, from the first one asked for', () => {
      expect(days(0, 3)).toEqual(['20', '21', '22']);
      expect(days(1, 3)).toEqual(['21', '22', '23']);
      expect(days(2, 4)).toEqual(['22', '23', '24', '25']);
      expect(columnWindow(week, 2, 4, TODAY).first).toBe(2);
    });

    it('take as many places as leave the screen full: one more than the columns left over', () => {
      expect(columnWindow(week, 0, 3, TODAY).places).toBe(5);
      expect(columnWindow(week, 0, 4, TODAY).places).toBe(4);
      expect(columnWindow(week, 0, 6, TODAY).places).toBe(2);
    });

    it('never leave room after the last column: a first one too far is the last place', () => {
      expect(days(4, 3)).toEqual(['24', '25', '26']);
      expect(days(5, 3)).toEqual(['24', '25', '26']);
      expect(columnWindow(week, 5, 3, TODAY).first).toBe(4);
      expect(days(9, 4)).toEqual(['23', '24', '25', '26']);
      expect(columnWindow(week, 9, 4, TODAY).first).toBe(3);
    });

    it('start at the first column when asked for one before it', () => {
      expect(days(-1, 3)).toEqual(['20', '21', '22']);
      expect(columnWindow(week, -1, 3, TODAY).first).toBe(0);
    });

    it('are all of them, in a single place, when they fit', () => {
      expect(days(0, 7)).toEqual(['20', '21', '22', '23', '24', '25', '26']);
      expect(columnWindow(week, 0, 7, TODAY).places).toBe(1);
      expect(days(3, 9)).toEqual(['20', '21', '22', '23', '24', '25', '26']);
      expect(columnWindow(week, 3, 9, TODAY)).toMatchObject({ first: 0, places: 1 });
    });
  });

  it('are none without dates', () => {
    expect(columnWindow(NO_DATES, 0, 4, TODAY)).toEqual({
      columns: [],
      years: NO_YEARS,
      first: 0,
      places: 1,
    });
  });

  it('name the years of the days on screen over them when they are not all of this year: two from the earlier, one of another year at the start', () => {
    const selection: DateSelection = {
      ...NO_DATES,
      singles: ['2026-12-30', '2027-01-02', '2027-01-03'],
      ranges: [{ start: '2026-12-31', end: '2027-01-01' }],
    };
    const years = (first: number, visible: number, today = '2026-11-29'): ColumnYears =>
      columnWindow(selection, first, visible, today).years;

    expect(years(0, 4)).toEqual({ start: '2026', end: '2027' });
    // A range counts for both its ends.
    expect(years(1, 1)).toEqual({ start: '2026', end: '2027' });
    expect(years(0, 1)).toEqual(NO_YEARS);
    expect(years(2, 2)).toEqual({ start: '2027', end: null });
    // Seen from the next year.
    expect(years(0, 1, '2027-01-05')).toEqual({ start: '2026', end: null });
    expect(years(1, 2, '2027-01-05')).toEqual({ start: '2026', end: '2027' });
    expect(years(2, 2, '2027-01-05')).toEqual(NO_YEARS);
  });

  it('name the first year at the start and the last at the end, whatever order the days come in', () => {
    // The range starts first and ends last; the date after its start is of the year between.
    const selection: DateSelection = {
      ...NO_DATES,
      singles: ['2027-03-01'],
      ranges: [{ start: '2026-12-31', end: '2028-01-02' }],
    };

    expect(columnWindow(selection, 0, 4, TODAY).years).toEqual({ start: '2026', end: '2028' });
  });
});
