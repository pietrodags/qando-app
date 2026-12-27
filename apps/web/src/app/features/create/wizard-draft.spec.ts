import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { rememberSignOut } from '../../core/auth/last-sign-out';
import { NO_DATES } from './date-selection';
import type { DayTimes } from './day-times';
import { NO_ENDING, type WizardDraft, WizardDrafts, newDraft } from './wizard-draft';

describe('the wizard draft', () => {
  const left: WizardDraft = {
    id: 'dR4fT0fC3n4D3v3r4n0_-1',
    step: 3,
    summary: false,
    details: { organizerName: 'Ana', nameFor: 'ana@example.com', title: 'Cena de verano' },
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
      voterIdentity: 'anonymous',
      email: 'ana@example.com',
    },
    code: {
      email: 'ana@example.com',
      resendAt: new Date(2026, 5, 15, 12, 0, 30).getTime(),
      sessionExpired: false,
    },
  };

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

  function drafts(): WizardDrafts {
    return TestBed.inject(WizardDrafts);
  }

  function empty(): WizardDraft {
    return { ...newDraft(), id: expect.stringMatching(/^[\w-]{22}$/) as string };
  }

  function onJune(day: number): void {
    vi.setSystemTime(new Date(2026, 5, day, 12));
  }

  function send(draft: WizardDraft): string {
    drafts().keep(draft);
    return drafts().toSend(draft).idempotencyKey;
  }

  function sendAgain(changes: (draft: WizardDraft) => WizardDraft = (draft) => draft): string {
    return send(changes(drafts().opening()));
  }

  const withDeadline =
    (deadline: string | null) =>
    (draft: WizardDraft): WizardDraft => ({ ...draft, ending: { ...draft.ending, deadline } });

  beforeEach(() => {
    // A tab without a draft, whatever the tests run before left (mutation runs share the storage).
    sessionStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    onJune(15);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('opens a new wizard while this tab has kept none: step 1, nothing asked, on the month of today', () => {
    expect(drafts().opening()).toEqual({
      id: expect.stringMatching(/^[\w-]{22}$/) as string,
      step: 1,
      summary: false,
      details: { organizerName: '', nameFor: '', title: '' },
      dates: { singles: [], ranges: [], saved: [], times: {}, timed: false },
      phrase: '',
      month: '2026-06',
      ending: { deadline: null, note: '', voterIdentity: 'named', email: '' },
      code: null,
    });
    expect(drafts().opening()).toEqual(empty());
  });

  it('opens a new wizard on the month of the day it is opened', () => {
    vi.setSystemTime(new Date(2026, 7, 1, 12));

    expect(newDraft().month).toBe('2026-08');
  });

  it('opens the draft kept, as it was left', () => {
    drafts().keep(left);

    expect(drafts().opening()).toEqual(left);
  });

  it('opens the draft kept with its times', () => {
    drafts().keep(timed);

    expect(drafts().opening()).toEqual(timed);
  });

  it('keeps only the last draft', () => {
    drafts().keep(timed);
    drafts().keep(left);

    expect(drafts().opening()).toEqual(left);
  });

  it('keeps the draft for this tab alone, gone when it closes', () => {
    drafts().keep(left);

    expect(sessionStorage).toHaveLength(1);
    expect(localStorage).toHaveLength(0);
  });

  it('opens a new wizard once the draft is forgotten', () => {
    drafts().keep(left);

    drafts().forget();

    expect(drafts().opening()).toEqual(empty());
    expect(sessionStorage).toHaveLength(0);
  });

  describe('opened on a later day', () => {
    it('drops the dates before today: the days of their own, and the ranges that began before it whole', () => {
      onJune(12);
      drafts().keep({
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

      expect(drafts().opening().dates).toEqual({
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
      drafts().keep({
        ...timed,
        dates: {
          ...timed.dates,
          singles: ['2026-06-13', '2026-06-20'],
          times: { '2026-06-13': times, '2026-06-20': times },
        },
      });
      onJune(15);

      expect(drafts().opening().dates.times).toEqual({ '2026-06-20': times });
    });

    it('opens the calendar on the month of today when the month left is past', () => {
      vi.setSystemTime(new Date(2026, 4, 30, 12));
      drafts().keep({ ...left, month: '2026-05' });
      onJune(1);

      expect(drafts().opening().month).toBe('2026-06');
    });

    it('goes back to the suggested deadline when the one chosen is past, and keeps one of today', () => {
      onJune(14);
      drafts().keep({ ...left, ending: { ...left.ending, deadline: '2026-06-14' } });
      onJune(15);
      expect(drafts().opening().ending).toEqual({ ...left.ending, deadline: null });

      drafts().keep({ ...left, ending: { ...left.ending, deadline: '2026-06-15' } });
      expect(drafts().opening().ending.deadline).toBe('2026-06-15');
    });

    it('opens the dates when no date is left, what was written in the smart calendar kept', () => {
      onJune(12);
      drafts().keep({
        ...left,
        dates: { ...left.dates, singles: ['2026-06-13'], ranges: [], saved: [] },
      });
      onJune(15);

      expect(drafts().opening()).toMatchObject({ step: 2, phrase: left.phrase });
    });

    it('forgets the code waited for when the step left is no longer the last, keeping the email', () => {
      onJune(12);
      drafts().keep({
        ...left,
        dates: { ...left.dates, singles: ['2026-06-13'], ranges: [], saved: [] },
      });
      onJune(15);

      expect(drafts().opening().code).toBeNull();
      expect(drafts().opening().ending.email).toBe('ana@example.com');
    });

    it('keeps the code waited for while the last step is still the step left', () => {
      onJune(12);
      drafts().keep({ ...left, dates: { ...left.dates, singles: ['2026-06-13'] } });
      onJune(15);

      expect(drafts().opening()).toMatchObject({ step: 3, code: left.code });
    });

    it('opens the last step when no date of its own is left to have times', () => {
      onJune(12);
      drafts().keep({ ...timed, step: 4, dates: { ...timed.dates, singles: ['2026-06-13'] } });
      onJune(15);

      expect(drafts().opening().step).toBe(3);
    });

    it('keeps the summary of the times while a date of its own can have times', () => {
      drafts().keep(timed);
      onJune(19);

      expect(drafts().opening()).toMatchObject({ step: 3, summary: true });
    });
  });

  it('opens step 1 when the title left is not valid', () => {
    drafts().keep({ ...left, details: { ...left.details, title: '  ' } });
    expect(drafts().opening().step).toBe(1);
  });

  it('opens the step left whatever the name, which the last step asks', () => {
    drafts().keep({ ...left, details: { ...left.details, organizerName: '' } });
    expect(drafts().opening().step).toBe(left.step);

    drafts().keep({ ...left, details: { ...left.details, organizerName: 'A' } });
    expect(drafts().opening().step).toBe(left.step);
  });

  describe('once somebody has signed out of this browser', () => {
    const nobodys: WizardDraft = {
      ...left,
      details: { organizerName: '', nameFor: '', title: 'Cena de verano' },
      ending: { ...left.ending, email: '' },
      code: null,
    };

    it('opens with the event, and without who was making it', () => {
      drafts().keep(left);

      rememberSignOut();

      expect(drafts().opening()).toEqual(nobodys);
      expect(drafts().opening()).toEqual(nobodys);
    });

    it('opens as it was left when it was kept since', () => {
      rememberSignOut();
      drafts().keep(left);

      expect(drafts().opening()).toEqual(left);
    });

    it('takes who was making it away for good when its event is sent since', () => {
      drafts().keep(left);
      rememberSignOut();

      drafts().toSend(left);

      expect(drafts().opening()).toEqual(nobodys);
    });

    it('is half made no more when it held an email alone', () => {
      drafts().keep({ ...newDraft(), ending: { ...NO_ENDING, email: 'ana@example.com' } });
      expect(drafts().halfMade()).toEqual({ title: null });

      rememberSignOut();

      expect(drafts().halfMade()).toBeNull();
    });

    it('is the same event when it is sent again', () => {
      drafts().keep(left);
      const before = send(left);

      rememberSignOut();

      expect(send(drafts().opening())).toBe(before);
    });

    it('is not taken for one kept before by a tab of an earlier version, where nobody has signed out', () => {
      drafts().keep(left);
      const key = sessionStorage.key(0) ?? '';
      const earlier = JSON.parse(sessionStorage.getItem(key) ?? '') as { lastSignOut?: null };
      delete earlier.lastSignOut;
      sessionStorage.setItem(key, JSON.stringify(earlier));

      expect(drafts().opening()).toEqual(left);
    });
  });

  describe('the event half made', () => {
    const opened: WizardDraft = {
      ...newDraft(),
      details: { organizerName: 'Ana', nameFor: 'ana@example.com', title: '' },
    };

    it('is none while this tab has kept no draft', () => {
      expect(drafts().halfMade()).toBeNull();
    });

    it("is none while nothing is written or chosen in any step: the name is the account's, the step and the month only where the organizer looked", () => {
      drafts().keep(opened);
      expect(drafts().halfMade()).toBeNull();

      drafts().keep({ ...opened, step: 2, month: '2026-09' });
      expect(drafts().halfMade()).toBeNull();
    });

    it('is named by the title kept, without the spaces around it', () => {
      drafts().keep({ ...left, details: { ...left.details, title: '  Cena de verano ' } });
      expect(drafts().halfMade()).toEqual({ title: 'Cena de verano' });
    });

    it('is the draft of a title alone, on step 1', () => {
      drafts().keep({ ...opened, details: { organizerName: '', nameFor: '', title: 'Café' } });
      expect(drafts().halfMade()).toEqual({ title: 'Café' });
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
      ['voting without names', { ending: { ...NO_ENDING, voterIdentity: 'anonymous' } }],
      ['voting with an email', { ending: { ...NO_ENDING, voterIdentity: 'verified' } }],
      ['an email', { ending: { ...NO_ENDING, email: 'ana@example.com' } }],
    ])('is one without a title with %s alone', (_what, chosen) => {
      drafts().keep({ ...opened, ...chosen });
      expect(drafts().halfMade()).toEqual({ title: null });
    });

    it('is one without a title with all else and a title erased to spaces', () => {
      drafts().keep({ ...left, details: { ...left.details, title: ' \n ' } });
      expect(drafts().halfMade()).toEqual({ title: null });
    });

    it('is none with nothing but spaces written', () => {
      drafts().keep({
        ...opened,
        details: { organizerName: 'Ana', nameFor: 'ana@example.com', title: ' \n ' },
        phrase: '  ',
        ending: { ...NO_ENDING, note: ' \n', email: ' ' },
      });
      expect(drafts().halfMade()).toBeNull();
    });

    it('is none with nothing but a date and a deadline gone before today, as the wizard opens without them', () => {
      drafts().keep({
        ...opened,
        dates: { ...NO_DATES, singles: ['2026-06-13'] },
        ending: { ...NO_ENDING, deadline: '2026-06-14' },
      });
      expect(drafts().halfMade()).toBeNull();
    });

    it('is none once the draft is forgotten', () => {
      drafts().keep(left);
      drafts().forget();
      expect(drafts().halfMade()).toBeNull();
    });
  });

  it('has an ID of its own, kept with it', () => {
    drafts().keep(left);
    expect(drafts().opening().id).toBe(left.id);

    drafts().forget();
    const next = drafts().opening().id;
    expect(next).not.toBe(left.id);
    expect(newDraft().id).not.toBe(next);
  });

  describe('sent', () => {
    it('says its event, with the deadline suggested that day while none is chosen', () => {
      expect(drafts().toSend(left).event).toEqual({
        title: 'Cena de verano',
        note: 'Cenamos en casa de Marta.',
        voterIdentity: 'anonymous',
        options: [
          { dates: { kind: 'single', date: '2026-06-20' }, time: null },
          { dates: { kind: 'range', start: '2026-06-26', end: '2026-06-28' }, time: null },
          { dates: { kind: 'range', start: '2026-07-03', end: '2026-07-05' }, time: null },
        ],
        deadline: '2026-06-18',
      });
      const suggested = withDeadline(null)(left);
      expect(drafts().toSend(suggested).event.deadline).toBe('2026-06-19');
    });

    it('has an idempotency key as the API asks for it', () => {
      expect(send(left)).toMatch(/^dR4fT0fC3n4D3v3r4n0_-1-[\w-]{1,11}$/);
    });

    it('has the same key again whatever the step, the month, the code, the phrase and who sends it', () => {
      const first = send(left);

      const again = send({
        ...left,
        step: 1,
        month: '2026-08',
        code: null,
        phrase: '',
        details: { ...left.details, organizerName: 'Bea', nameFor: 'bea@example.com' },
        ending: { ...left.ending, email: 'bea@example.com' },
      });

      expect(again).toBe(first);
    });

    it.each([
      ['draft', { ...left, id: 'An0th3rDr4ft0fC3n4_-22' }],
      ['title', { ...left, details: { ...left.details, title: 'Cena de verana' } }],
      ['date', { ...left, dates: { ...left.dates, singles: ['2026-06-21'] } }],
      ['deadline', withDeadline('2026-06-17')(left)],
      ['note', { ...left, ending: { ...left.ending, note: 'Cenamos en casa de Marto.' } }],
      ['voting', { ...left, ending: { ...left.ending, voterIdentity: 'verified' as const } }],
    ])('has another key with another %s, and its own again once put back', (_what, changed) => {
      const first = send(left);

      expect(send(changed)).not.toBe(first);

      expect(send(left)).toBe(first);
    });

    it('has the same key another day, without the dates and the deadline gone past meanwhile', () => {
      const first = send(withDeadline('2026-06-15')(left));
      onJune(16);
      expect(sendAgain()).toBe(first);

      onJune(21);

      expect(drafts().opening().dates.singles).toEqual([]);
      expect(sendAgain()).toBe(first);
    });

    it('has the same key another day in a page left open, which still holds what has gone past', () => {
      const first = send(withDeadline('2026-06-15')(left));

      onJune(21);

      expect(send(withDeadline('2026-06-15')(left))).toBe(first);
    });

    it('has another key another day once something else changes too', () => {
      const first = send(left);
      onJune(21);

      const again = sendAgain((draft) => ({
        ...draft,
        details: { ...draft.details, title: 'Cena de otoño' },
      }));

      expect(again).not.toBe(first);
    });

    describe('with the deadline suggested', () => {
      const suggested: WizardDraft = {
        ...withDeadline(null)(left),
        dates: { ...left.dates, singles: ['2026-06-30'], ranges: [], saved: [] },
      };

      it('has the same key another day, another one suggested', () => {
        const first = send(suggested);
        onJune(16);

        expect(sendAgain()).toBe(first);
        expect(drafts().toSend(suggested).event.deadline).toBe('2026-06-23');
      });

      it.each([15, 16])('has the same key on 15 June once that day is chosen on the %i', (day) => {
        const first = send(suggested);
        onJune(day);

        expect(sendAgain(withDeadline('2026-06-22'))).toBe(first);
      });

      it('has another key once another day is chosen, also the one suggested later', () => {
        const first = send(suggested);
        onJune(16);

        expect(sendAgain(withDeadline('2026-06-23'))).not.toBe(first);
      });

      it('has the key of the last of two events that a new day leaves the same', () => {
        send(suggested);
        const last = send(withDeadline('2026-06-15')(suggested));
        onJune(16);

        expect(sendAgain()).toBe(last);
      });

      it('has the key of the last send for a day chosen, the one of two suggested', () => {
        const first = send(suggested);
        onJune(16);
        sendAgain();

        expect(sendAgain(withDeadline('2026-06-23'))).toBe(first);
      });
    });

    it('has the same key once a range marked in the calendar is saved, or a saved one marked', () => {
      const first = send(left);
      const { ranges, saved } = left.dates;

      const allSaved = [...ranges, ...saved];
      expect(send({ ...left, dates: { ...left.dates, ranges: [], saved: allSaved } })).toBe(first);
      expect(send({ ...left, dates: { ...left.dates, ranges: saved, saved: ranges } })).toBe(first);
    });

    it('leaves in the tab no email or name of who sent it once they are taken away', () => {
      send(left);

      drafts().keep({
        ...left,
        details: { ...left.details, organizerName: '', nameFor: '' },
        ending: { ...left.ending, email: '' },
        code: null,
      });

      const kept = Object.values(sessionStorage).join();
      expect(kept).toContain('Cena de verano');
      expect(kept).not.toContain('Ana');
      expect(kept).not.toContain('ana@example.com');
    });

    it('does not bring back a draft forgotten or replaced meanwhile', () => {
      drafts().toSend(left);
      expect(drafts().opening()).toEqual(empty());

      const other = { ...left, id: 'An0th3rDr4ft0fC3n4_-22' };
      drafts().keep(other);
      drafts().toSend(left);
      expect(drafts().opening()).toEqual(other);
    });
  });

  describe('once its event is created', () => {
    it('is half made no more, and the wizard opens new', () => {
      drafts().created(send(left));

      expect(drafts().halfMade()).toBeNull();
      expect(drafts().opening()).toEqual(empty());
      expect(drafts().opening().id).not.toBe(left.id);
    });

    it.each([
      ['another step', { ...left, step: 1, month: '2026-08' }],
      ['no code waited for', { ...left, code: null }],
      ['another email', { ...left, ending: { ...left.ending, email: 'bea@example.com' } }],
      ['another name', { ...left, details: { ...left.details, organizerName: 'Bea' } }],
      [
        'spaces around what is written',
        {
          ...left,
          details: { ...left.details, title: ' Cena de verano ' },
          ending: { ...left.ending, note: `${left.ending.note}\n` },
        },
      ],
    ])('stays so when it is kept again, the wizard open with %s', (_what, open) => {
      drafts().created(send(left));

      drafts().keep(open);

      expect(drafts().halfMade()).toBeNull();
    });

    it.each([
      ['title', { ...left, details: { ...left.details, title: 'Cena de otoño' } }],
      ['dates', { ...left, dates: { ...left.dates, singles: ['2026-06-21'] } }],
      ['deadline', { ...left, ending: { ...left.ending, deadline: null } }],
      ['note', { ...left, ending: { ...left.ending, note: '' } }],
      ['voting', { ...left, ending: { ...left.ending, voterIdentity: 'verified' as const } }],
      ['phrase in the smart calendar', { ...left, phrase: 'el jueves 16' }],
      // With times to ask there is another step before the last, which holds the code.
      ['"Horario"', { ...left, dates: { ...left.dates, timed: true }, code: null }],
    ])('is half made again with another %s', (_what, changed) => {
      drafts().created(send(left));

      drafts().keep(changed);

      expect(drafts().halfMade()).not.toBeNull();
      expect(drafts().opening()).toEqual(changed);
    });

    it('is half made no more either when it was changed meanwhile and that event was created first', () => {
      const first = send(left);
      drafts().created(send({ ...left, details: { ...left.details, title: 'Cena de otoño' } }));

      drafts().created(first);

      expect(drafts().halfMade()).toBeNull();
    });

    it('is half made still when something was written in it before the answer', () => {
      const sent = send(left);
      drafts().keep({ ...left, phrase: 'el jueves 16' });

      drafts().created(sent);

      expect(drafts().halfMade()).not.toBeNull();
    });

    it('is half made no more either when its wizard was opened again another day', () => {
      const sent = send(withDeadline('2026-06-15')(left));
      onJune(21);
      drafts().keep(drafts().opening());

      drafts().created(sent);

      expect(drafts().halfMade()).toBeNull();
    });

    it('leaves alone the draft of another event, the same in all it holds', () => {
      const other = { ...left, id: 'An0th3rDr4ft0fC3n4_-22' };
      const sent = send(left);
      drafts().created(sent);
      drafts().keep(other);
      expect(drafts().opening()).toEqual(other);

      drafts().created(sent);

      expect(drafts().halfMade()).not.toBeNull();
    });

    it('tells whoever looks at the event half made', () => {
      const sent = send(left);
      const halfMade = computed(() => drafts().halfMade());
      expect(halfMade()).toEqual({ title: 'Cena de verano' });

      drafts().created(sent);

      expect(halfMade()).toBeNull();
      expect(drafts().creations()).toBe(1);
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
    drafts().keep(left);
    const key = sessionStorage.key(0) ?? '';

    sessionStorage.setItem(key, written(sessionStorage.getItem(key) ?? ''));

    expect(drafts().opening()).toEqual(empty());
    expect(drafts().halfMade()).toBeNull();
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
      drafts().created(send(left));
    }).not.toThrow();
    expect(drafts().opening()).toEqual(empty());
    expect(drafts().halfMade()).toBeNull();
    expect(() => {
      drafts().forget();
    }).not.toThrow();
  });
});
