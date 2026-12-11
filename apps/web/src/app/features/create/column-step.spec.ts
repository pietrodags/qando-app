import { underHours } from './column-step';
import { type DateSelection, NO_DATES, withTimes } from './date-selection';
import { type DayTime, type DayTimes } from './day-times';

const NINE: DayTime = { kind: 'single', at: '09:00' };
const TEN: DayTime = { kind: 'single', at: '10:00' };

const SAVED: DateSelection = {
  ...NO_DATES,
  timed: true,
  singles: ['2026-07-01', '2026-07-02'],
  times: {
    '2026-07-01': { marked: [], saved: [NINE] },
    '2026-07-02': { marked: [], saved: [NINE, TEN] },
  },
};

describe('What is under the hours', () => {
  const after = (date: string, times: DayTimes): string =>
    underHours(withTimes(SAVED, date, times));

  it('is the same as an hour is marked, on a day with saved times or without', () => {
    const marked = after('2026-07-01', { marked: [TEN], saved: [NINE] });
    expect(marked).toBe(underHours(SAVED));

    const none: DateSelection = { ...SAVED, times: {} };
    const first = withTimes(none, '2026-07-01', { marked: [NINE], saved: [] });
    expect(first).not.toEqual(none);
    expect(underHours(first)).toBe(underHours(none));
  });

  it('is another as a time is saved or deleted', () => {
    const saved = after('2026-07-01', { marked: [], saved: [NINE, TEN] });
    const deleted = after('2026-07-02', { marked: [], saved: [NINE] });

    expect(new Set([underHours(SAVED), saved, deleted]).size).toBe(3);
  });

  it('is another as the last time goes from a day to another', () => {
    const one = (date: string): string =>
      underHours({ ...SAVED, times: { [date]: { marked: [], saved: [NINE] } } });

    expect(one('2026-07-01')).not.toBe(one('2026-07-02'));
  });

  it('is another as the options are counted', () => {
    const singles = (count: number): DateSelection => ({
      ...NO_DATES,
      singles: Array.from({ length: count }, (_, place) =>
        new Date(Date.UTC(2026, 6, 1 + place)).toISOString().slice(0, 10),
      ),
    });

    expect(underHours(singles(50))).not.toBe(underHours(singles(49)));
    expect(underHours(singles(51))).toBe(underHours(singles(50)));
  });
});
