import { NO_DATES } from './date-selection';
import type { DayTimes } from './day-times';
import { NO_ENDING } from './wizard-finish';
import {
  type WizardDraft,
  forgetDraft,
  halfMadeEvent,
  keepDraft,
  newDraft,
  openingDraft,
} from './wizard-draft';

describe('the wizard draft', () => {
  /**
   * Ana's wizard left on its last step, everything asked, after a send whose answer was lost and
   * while the code sent to her email is waited for.
   */
  const left: WizardDraft = {
    step: 3,
    summary: false,
    details: { organizerName: 'Ana', title: 'Cena de verano' },
    dates: {
      singles: ['2026-06-20'],
      ranges: [{ start: '2026-06-26', end: '2026-06-28' }],
      saved: [{ start: '2026-07-03', end: '2026-07-05' }],
      times: {},
      timed: false,
    },
    phrase: 'el sábado y el finde siguiente',
    month: '2026-07',
    ending: {
      deadline: '2026-06-18',
      note: 'Cenamos en casa de Marta.',
      anonymous: true,
      email: 'ana@example.com',
    },
    sent: { token: 'tK3nAbCdEfGhIjKlMnOpQr', body: '{"title":"Cena de verano"}' },
    code: {
      email: 'ana@example.com',
      resendAt: new Date(2026, 5, 15, 12, 0, 30).getTime(),
      sessionExpired: false,
    },
    proposedName: { name: 'Ana', email: 'ana@example.com' },
  };

  /** The same wizard with times asked for, left on the summary of its times, in step 3. */
  const timed: WizardDraft = {
    ...left,
    step: 3,
    summary: true,
    code: null,
    dates: {
      ...left.dates,
      times: {
        '2026-06-20': {
          marked: [{ kind: 'single', at: '18:15' }],
          saved: [{ kind: 'range', start: '20:00', end: '22:00' }],
        },
      },
      timed: true,
    },
  };

  /** Sets the clock of the person to noon of a day of June 2026. */
  function onJune(day: number): void {
    vi.setSystemTime(new Date(2026, 5, day, 12));
  }

  beforeEach(() => {
    // A tab without a draft, whatever the tests run before left (mutation runs share the storage).
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    // Monday 15 June 2026.
    onJune(15);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('opens a new wizard while this tab has kept none: step 1, nothing asked, on the month of today', () => {
    expect(openingDraft()).toEqual({
      step: 1,
      summary: false,
      details: { organizerName: '', title: '' },
      dates: { singles: [], ranges: [], saved: [], times: {}, timed: false },
      phrase: '',
      month: '2026-06',
      ending: { deadline: null, note: '', anonymous: false, email: '' },
      sent: null,
      code: null,
      proposedName: null,
    });
    expect(newDraft()).toEqual(openingDraft());
  });

  it('opens a new wizard on the month of the day it is opened', () => {
    vi.setSystemTime(new Date(2026, 7, 1, 12));

    expect(newDraft().month).toBe('2026-08');
  });

  it('opens the draft kept, as it was left', () => {
    keepDraft(left);

    expect(openingDraft()).toEqual(left);
  });

  it('opens the draft kept with its times', () => {
    keepDraft(timed);

    expect(openingDraft()).toEqual(timed);
  });

  it('keeps only the last draft', () => {
    keepDraft(timed);
    keepDraft(left);

    expect(openingDraft()).toEqual(left);
  });

  it('keeps the draft for this tab alone, gone when it closes', () => {
    keepDraft(left);

    expect(sessionStorage).toHaveLength(1);
    expect(localStorage).toHaveLength(0);
  });

  it('opens a new wizard once the draft is forgotten', () => {
    keepDraft(left);

    forgetDraft();

    expect(openingDraft()).toEqual(newDraft());
    expect(sessionStorage).toHaveLength(0);
  });

  describe('opened on a later day', () => {
    it('drops the dates before today: the days of their own, and the ranges that began before it whole', () => {
      onJune(12);
      keepDraft({
        ...left,
        dates: {
          singles: ['2026-06-12', '2026-06-15', '2026-06-20'],
          ranges: [
            { start: '2026-06-13', end: '2026-06-16' },
            { start: '2026-06-26', end: '2026-06-28' },
          ],
          saved: [
            { start: '2026-06-14', end: '2026-06-15' },
            { start: '2026-06-15', end: '2026-06-17' },
          ],
          times: {},
          timed: false,
        },
      });
      onJune(15);

      expect(openingDraft().dates).toEqual({
        singles: ['2026-06-15', '2026-06-20'],
        ranges: [{ start: '2026-06-26', end: '2026-06-28' }],
        saved: [{ start: '2026-06-15', end: '2026-06-17' }],
        times: {},
        timed: false,
      });
    });

    it('drops the times of a date dropped and keeps the others', () => {
      onJune(12);
      const times: DayTimes = { marked: [{ kind: 'single', at: '18:15' }], saved: [] };
      keepDraft({
        ...timed,
        dates: {
          ...timed.dates,
          singles: ['2026-06-13', '2026-06-20'],
          times: { '2026-06-13': times, '2026-06-20': times },
        },
      });
      onJune(15);

      expect(openingDraft().dates.times).toEqual({ '2026-06-20': times });
    });

    it('opens the calendar on the month of today when the month left is past', () => {
      vi.setSystemTime(new Date(2026, 4, 30, 12));
      keepDraft({ ...left, month: '2026-05' });
      onJune(1);

      expect(openingDraft().month).toBe('2026-06');
    });

    it('goes back to the suggested deadline when the one chosen is past, and keeps one of today', () => {
      onJune(14);
      keepDraft({ ...left, ending: { ...left.ending, deadline: '2026-06-14' } });
      onJune(15);
      expect(openingDraft().ending).toEqual({ ...left.ending, deadline: null });

      keepDraft({ ...left, ending: { ...left.ending, deadline: '2026-06-15' } });
      expect(openingDraft().ending.deadline).toBe('2026-06-15');
    });

    it('opens the dates when no date is left, what was written in the smart calendar kept', () => {
      onJune(12);
      keepDraft({
        ...left,
        dates: { ...left.dates, singles: ['2026-06-13'], ranges: [], saved: [] },
      });
      onJune(15);

      expect(openingDraft()).toMatchObject({ step: 2, phrase: left.phrase });
    });

    it('forgets the code waited for when the step left is no longer the last, keeping the email', () => {
      onJune(12);
      keepDraft({
        ...left,
        dates: { ...left.dates, singles: ['2026-06-13'], ranges: [], saved: [] },
      });
      onJune(15);

      expect(openingDraft().code).toBeNull();
      expect(openingDraft().ending.email).toBe('ana@example.com');
    });

    it('keeps the code waited for while the last step is still the step left', () => {
      onJune(12);
      keepDraft({ ...left, dates: { ...left.dates, singles: ['2026-06-13'] } });
      onJune(15);

      expect(openingDraft()).toMatchObject({ step: 3, code: left.code });
    });

    it('opens the last step when no date of its own is left to have times', () => {
      onJune(12);
      keepDraft({ ...timed, step: 4, dates: { ...timed.dates, singles: ['2026-06-13'] } });
      onJune(15);

      expect(openingDraft().step).toBe(3);
    });

    it('keeps the summary of the times while a date of its own can have times', () => {
      keepDraft(timed);
      onJune(19);

      expect(openingDraft()).toMatchObject({ step: 3, summary: true });
    });
  });

  it('opens step 1 when the title left is not valid', () => {
    keepDraft({ ...left, details: { ...left.details, title: '  ' } });
    expect(openingDraft().step).toBe(1);
  });

  it('opens the step left whatever the name, which the last step asks', () => {
    keepDraft({ ...left, details: { ...left.details, organizerName: '' } });
    expect(openingDraft().step).toBe(left.step);

    keepDraft({ ...left, details: { ...left.details, organizerName: 'A' } });
    expect(openingDraft().step).toBe(left.step);
  });

  describe('the event half made', () => {
    /** The wizard as it opened for Ana: nothing written or chosen, her name filled in. */
    const opened: WizardDraft = {
      ...newDraft(),
      details: { organizerName: 'Ana', title: '' },
      proposedName: { name: 'Ana', email: 'ana@example.com' },
    };

    it('is none while this tab has kept no draft', () => {
      expect(halfMadeEvent()).toBeNull();
    });

    it("is none while nothing is written or chosen in any step: the name is the account's, the step and the month only where the organizer looked", () => {
      keepDraft(opened);
      expect(halfMadeEvent()).toBeNull();

      keepDraft({ ...opened, step: 2, month: '2026-09' });
      expect(halfMadeEvent()).toBeNull();
    });

    it('is named by the title kept, without the spaces around it', () => {
      keepDraft({ ...left, details: { ...left.details, title: '  Cena de verano ' } });
      expect(halfMadeEvent()).toEqual({ title: 'Cena de verano' });
    });

    it('is the draft of a title alone, on step 1', () => {
      keepDraft({ ...opened, details: { organizerName: '', title: 'Café' } });
      expect(halfMadeEvent()).toEqual({ title: 'Café' });
    });

    it.each<[string, Partial<WizardDraft>]>([
      ['a date of its own', { dates: { ...NO_DATES, singles: ['2026-06-20'] } }],
      ['a range', { dates: { ...NO_DATES, ranges: [{ start: '2026-06-26', end: '2026-06-28' }] } }],
      [
        'a saved range',
        { dates: { ...NO_DATES, saved: [{ start: '2026-07-03', end: '2026-07-05' }] } },
      ],
      ['times asked for', { dates: { ...NO_DATES, timed: true } }],
      ["the calendar's phrase", { phrase: 'el sábado' }],
      ['a deadline', { ending: { ...NO_ENDING, deadline: '2026-06-18' } }],
      ['a note', { ending: { ...NO_ENDING, note: 'Cenamos en casa de Marta.' } }],
      ['voting without names', { ending: { ...NO_ENDING, anonymous: true } }],
      ['an email', { ending: { ...NO_ENDING, email: 'ana@example.com' } }],
    ])('is one without a title with %s alone', (_what, chosen) => {
      keepDraft({ ...opened, ...chosen });
      expect(halfMadeEvent()).toEqual({ title: null });
    });

    it('is one without a title with all else and a title erased to spaces', () => {
      keepDraft({ ...left, details: { ...left.details, title: ' \n ' } });
      expect(halfMadeEvent()).toEqual({ title: null });
    });

    it('is none with nothing but spaces written', () => {
      keepDraft({
        ...opened,
        details: { organizerName: 'Ana', title: ' \n ' },
        phrase: '  ',
        ending: { ...NO_ENDING, note: ' \n', email: ' ' },
      });
      expect(halfMadeEvent()).toBeNull();
    });

    it('is none with nothing but a date and a deadline gone before today, as the wizard opens without them', () => {
      keepDraft({
        ...opened,
        dates: { ...NO_DATES, singles: ['2026-06-13'] },
        ending: { ...NO_ENDING, deadline: '2026-06-14' },
      });
      expect(halfMadeEvent()).toBeNull();
    });

    it('is none once the draft is forgotten', () => {
      keepDraft(left);
      forgetDraft();
      expect(halfMadeEvent()).toBeNull();
    });
  });

  it.each([
    ['something that is not JSON', () => 'not a draft'],
    ['nothing', () => 'null'],
    ['an object without a draft', () => '{}'],
    [
      'a draft kept by another version of the wizard',
      (kept: string) => {
        const { version, ...rest } = JSON.parse(kept) as { version: number };
        return JSON.stringify({ ...rest, version: version - 1 });
      },
    ],
  ])('opens a new wizard when this tab holds %s', (_what, written) => {
    keepDraft(left);
    const key = sessionStorage.key(0) ?? '';

    sessionStorage.setItem(key, written(sessionStorage.getItem(key) ?? ''));

    expect(openingDraft()).toEqual(newDraft());
    expect(halfMadeEvent()).toBeNull();
  });

  it('goes on without a draft in a tab whose storage is refused', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Refused', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Refused', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Refused', 'SecurityError');
    });

    expect(() => {
      keepDraft(left);
    }).not.toThrow();
    expect(openingDraft()).toEqual(newDraft());
    expect(halfMadeEvent()).toBeNull();
    expect(() => {
      forgetDraft();
    }).not.toThrow();
  });
});
