import { Component, type Type, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { type TestScreen, installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { type DateSelection, NO_DATES } from './date-selection';
import { type DayTimes, NO_TIMES } from './day-times';
import { HourColumn } from './hour-column';
import { WizardDates } from './wizard-dates';
import { WizardSummary } from './wizard-summary';
import { WizardTimes } from './wizard-times';

@Component({
  imports: [WizardDates],
  template: `<app-wizard-dates [(selection)]="selection" month="2026-06" phrase="" />`,
})
class DatesHost {
  readonly selection = signal<DateSelection>(NO_DATES);
}

@Component({
  imports: [HourColumn],
  template: `<app-hour-column [(times)]="times" [full]="full" />`,
})
class ColumnHost {
  readonly times = signal<DayTimes>(NO_TIMES);
  readonly full = signal(false);
}

@Component({
  imports: [WizardTimes],
  template: `<app-wizard-times [(selection)]="selection" />`,
})
class TimesHost {
  readonly selection = signal<DateSelection>({ ...NO_DATES, timed: true, singles: JULY_AND_ON });
}

@Component({
  imports: [WizardSummary],
  template: `<app-wizard-summary [(selection)]="selection" />`,
})
class SummaryHost {
  readonly selection = signal<DateSelection>({ ...NO_DATES, timed: true, singles: JULY_AND_ON });
}

const JULY_AND_ON = Array.from({ length: 49 }, (_, place) =>
  new Date(Date.UTC(2026, 6, 1 + place)).toISOString().slice(0, 10),
);

const JUNE_20 = { start: '2026-06-20', end: '2026-06-21' };
const JUNE_25 = { start: '2026-06-25', end: '2026-06-27' };

describe('The motion of what is saved', () => {
  let screen: TestScreen;
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let page: HTMLElement;

  beforeEach(() => {
    // A part that leaves is held on the page by Angular's leave animations, off in tests by
    // default.
    TestBed.configureTestingModule({ animationsEnabled: true, providers: [provideI18n()] });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12));
    screen = installTestScreen();
    installHeights();
    clock = installMotionClock();
    resizes = installResizeObserver();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function render<T>(
    host: Type<T>,
    prepare: (host: T) => void = () => undefined,
  ): Promise<ComponentFixture<T>> {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = TestBed.createComponent(host);
    prepare(fixture.componentInstance);
    await fixture.whenStable();
    page = fixture.nativeElement as HTMLElement;
    return fixture;
  }

  function get(selector: string): HTMLElement {
    const found = page.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  describe('on the days', () => {
    async function dates(
      saved: DateSelection['saved'] = [],
    ): Promise<(saved: DateSelection['saved']) => Promise<void>> {
      const fixture = await render(DatesHost, (host) => {
        host.selection.set({ ...NO_DATES, saved });
      });
      return async (next) => {
        fixture.componentInstance.selection.set({ ...NO_DATES, saved: next });
        await fixture.whenStable();
      };
    }

    it('unfolds the saved ranges under the calendar as the first one is saved, fading them in', async () => {
      const save = await dates();

      await save([JUNE_20]);

      const box = get('.saved-box');
      expect(box.style.height).toBe('0px');
      expect(get('.saved-title').style.opacity).toBe('0');
      expect(get('app-saved-pills').style.opacity).toBe('0');
      get('.saved-ranges').dataset['height'] = '100';
      clock.advance(200);
      expect(parseFloat(box.style.height)).toBeCloseTo(87.5, 1);

      clock.advance(200);
      expect(box.getAttribute('style') ?? '').toBe('');
    });

    it('shows them at once as the step opens with some saved', async () => {
      await dates([JUNE_20]);

      expect(get('.saved-box').getAttribute('style')).toBeNull();
      expect(get('app-saved-pills').getAttribute('style')).toBeNull();
    });

    it('glides to a new row of them', async () => {
      const save = await dates([JUNE_20]);
      get('.saved-ranges').dataset['height'] = '100';
      resizes.draw();

      get('.saved-ranges').dataset['height'] = '140';
      await save([JUNE_20, JUNE_25]);

      expect(get('.saved-box').style.height).toBe('100px');
    });

    it('stays still as a day is marked', async () => {
      const fixture = await render(DatesHost, (host) => {
        host.selection.set({ ...NO_DATES, saved: [JUNE_20] });
      });
      resizes.draw();

      fixture.componentInstance.selection.update((selection) => ({
        ...selection,
        singles: ['2026-06-24'],
        saved: [...selection.saved],
      }));
      await fixture.whenStable();

      expect(get('.saved-box').getAttribute('style')).toBeNull();
    });

    it('folds them as the last one is deleted, still seen and out of reach until then', async () => {
      const save = await dates([JUNE_20]);
      get('.saved-ranges').dataset['height'] = '100';

      await save([]);

      expect(get('.saved-box').style.height).toBe('100px');
      expect(get('.saved-ranges').inert).toBe(true);
      expect(get('.saved-ranges .pill').textContent).toContain('20');

      clock.advance(400);
      await vi.waitFor(() => {
        expect(page.querySelector('app-saved-pills')).toBeNull();
      });
      expect(get('.saved-box').getAttribute('style') ?? '').toBe('');
    });
  });

  describe('on the hours', () => {
    it('glides the column’s lists to the saved times that come under the hours, what is under them going down with them', async () => {
      const fixture = await render(ColumnHost);
      get('.lists').dataset['height'] = '300';
      resizes.draw();

      get('.lists').dataset['height'] = '340';
      fixture.componentInstance.times.set({
        ...NO_TIMES,
        saved: [{ kind: 'single', at: '09:00' }],
      });
      await fixture.whenStable();

      const box = get('.lists-box');
      expect(box.style.height).toBe('300px');
      expect(box.contains(get('.hours'))).toBe(true);
      expect(box.contains(get('.clear-place'))).toBe(false);
      expect(get('app-saved-pills').style.opacity).toBe('0');
    });

    it('stays still as a time is marked', async () => {
      const fixture = await render(ColumnHost, (host) => {
        host.times.set({ ...NO_TIMES, saved: [{ kind: 'single', at: '09:00' }] });
      });
      resizes.draw();

      fixture.componentInstance.times.update((times) => ({
        ...times,
        marked: [{ kind: 'single', at: '10:00' }],
      }));
      await fixture.whenStable();

      expect(get('.lists-box').getAttribute('style')).toBeNull();
    });

    it('glides the room of the trash as it goes with the last time of the column', async () => {
      const fixture = await render(ColumnHost, (host) => {
        host.times.set({ ...NO_TIMES, saved: [{ kind: 'single', at: '09:00' }] });
      });
      get('.clear-place').dataset['height'] = '40';
      resizes.draw();

      get('.clear-place').dataset['height'] = '0';
      fixture.componentInstance.times.set(NO_TIMES);
      await fixture.whenStable();

      expect(get('.clear-box').style.height).toBe('40px');
    });

    describe('of several days', () => {
      async function saveOnTheFirst(): Promise<readonly HTMLElement[]> {
        const fixture = await render(TimesHost, (host) => {
          host.selection.update((selection) => ({
            ...selection,
            singles: JULY_AND_ON.slice(0, 2),
          }));
        });
        const lists = [...page.querySelectorAll<HTMLElement>('.lists')];
        for (const list of lists) list.dataset['height'] = '300';
        resizes.draw();

        fixture.componentInstance.selection.update((selection) => ({
          ...selection,
          times: { '2026-07-01': { ...NO_TIMES, saved: [{ kind: 'single', at: '09:00' }] } },
        }));
        await fixture.whenStable();
        return [...page.querySelectorAll<HTMLElement>('.lists-box')];
      }

      it('glides the lists of them all where a time saved on one changes the room of every list', async () => {
        const boxes = await saveOnTheFirst();

        expect(boxes.map(({ style }) => style.height)).toEqual(['300px', '300px']);
      });

      it('glides only the lists of the day where their room is not measured', async () => {
        screen.set('(min-width: 650px)', true);

        const boxes = await saveOnTheFirst();

        expect(boxes.map(({ style }) => style.height)).toEqual(['300px', '']);
      });

      it('leaves them still as an hour is marked', async () => {
        const fixture = await render(TimesHost, (host) => {
          host.selection.update((selection) => ({
            ...selection,
            singles: JULY_AND_ON.slice(0, 2),
          }));
        });
        resizes.draw();

        fixture.componentInstance.selection.update((selection) => ({
          ...selection,
          times: { '2026-07-01': { ...NO_TIMES, marked: [{ kind: 'single', at: '09:00' }] } },
        }));
        await fixture.whenStable();

        expect(get('.lists-box').getAttribute('style')).toBeNull();
      });
    });

    describe('as the options are counted', () => {
      const ONE_MORE = {
        '2026-07-01': {
          ...NO_TIMES,
          marked: [
            { kind: 'single', at: '09:00' },
            { kind: 'single', at: '10:00' },
          ],
        },
      } as const;

      async function count(host: Type<TimesHost | SummaryHost>): Promise<void> {
        const fixture = await render(host);
        page.querySelector<HTMLElement>('button.edit')?.click();
        await fixture.whenStable();
        get('.lists').dataset['height'] = '300';
        get('app-option-counter').dataset['height'] = '24';
        resizes.draw();

        get('.lists').dataset['height'] = '259';
        get('app-option-counter').dataset['height'] = '60';
        fixture.componentInstance.selection.update((selection) => ({
          ...selection,
          times: ONE_MORE,
        }));
        await fixture.whenStable();
        expect(get('.counter').textContent).toContain('50');
      }

      for (const [step, host] of [
        ['the times', TimesHost],
        ['a column corrected in the summary', SummaryHost],
      ] as const) {
        it(`glides the room of the counter that comes over the arrows of ${step}, fading it in`, async () => {
          await count(host);

          expect(get('.over-arrows').style.height).toBe('24px');
          expect(get('.counter').style.opacity).toBe('0');
        });

        it(`glides to the hours that the counter leaves room for on ${step}`, async () => {
          await count(host);

          expect(get('.lists-box').style.height).toBe('300px');
        });

        it(`leaves the hours still where the counter takes no room from them on ${step}`, async () => {
          screen.set('(min-width: 650px)', true);

          await count(host);

          expect(get('.lists-box').style.height).toBe('');
        });
      }
    });
  });
});
