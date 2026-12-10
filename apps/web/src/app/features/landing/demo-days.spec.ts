import { dayOf, demoMonth } from './demo-days';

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
