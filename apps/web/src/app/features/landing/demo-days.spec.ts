import { dayOf, demoMonth, otherDeadline } from './demo-days';

describe('demoMonth', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['2026-12-10T12:00', '2027-01'],
    ['2027-01-31T12:00', '2027-02'],
  ])('is on %s the month after', (now, month) => {
    vi.useFakeTimers({ now: new Date(now) });

    expect(demoMonth()).toBe(month);
  });
});

describe('dayOf', () => {
  it.each([
    ['2027-01', '2027-01-04'], // its 1st is a Friday
    ['2027-02', '2027-02-01'], // a Monday
    ['2027-06', '2027-06-07'], // a Tuesday
    ['2027-08', '2027-08-02'], // a Sunday
  ])('starts the first whole week of %s on its first Monday', (month, monday) => {
    expect(dayOf(month, 0, 0)).toBe(monday);
  });

  it('counts the days from Monday and the weeks from the first whole one', () => {
    expect(dayOf('2027-01', 2, 4)).toBe('2027-01-22');
  });
});

describe('otherDeadline', () => {
  it.each([
    ['2027-01-04', '2027-01-06', [3, 4, 5, 6, 7]],
    ['2027-01-01', '2027-01-03', [1, 2, 3, 4, 5]],
    ['2027-01-28', '2027-01-30', [27, 28, 29, 30, 31]],
    ['2027-01-29', '2027-01-31', [27, 28, 29, 30, 31]],
    ['2027-01-30', '2027-01-28', [27, 28, 29, 30, 31]],
    ['2027-02-28', '2027-02-26', [24, 25, 26, 27, 28]],
  ])('for %s is %s, among the days of its month around both', (deadline, other, offered) => {
    expect(otherDeadline(deadline)).toEqual({ deadline: other, offered });
  });
});
