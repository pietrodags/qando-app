import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { type DateSelection, NO_DATES } from './date-selection';
import type { NoticeLine } from './notice-box';
import { WizardDates } from './wizard-dates';

@Component({
  imports: [WizardDates],
  template: `<app-wizard-dates
    [(selection)]="selection"
    [(month)]="month"
    phrase=""
    [(notices)]="notices"
  />`,
})
class Host {
  readonly selection = signal<DateSelection>(NO_DATES);
  readonly month = signal('2026-06');
  readonly notices = signal<readonly NoticeLine[]>([]);
}

const UNCLEAR: NoticeLine = { lead: null, text: 'No hemos entendido bien tu petición.' };

describe('The motion of the dates step', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12));
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function render(prepare: (host: Host) => void = () => undefined): Promise<void> {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(Host);
    prepare(fixture.componentInstance);
    await fixture.whenStable();
  }

  function get(selector: string): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  async function click(target: HTMLElement): Promise<void> {
    target.click();
    await fixture.whenStable();
  }

  describe('as the month changes', () => {
    const FIVE_WEEKS = 200;
    const SIX_WEEKS = 240;

    beforeEach(() => {
      installHeights();
    });

    /** On `month`, its days drawn `drawn` tall, then as tall as the next month's: `next`. */
    async function onMonth(month: string, drawn: number, next: number): Promise<void> {
      await render((host) => {
        host.month.set(month);
      });
      get('.weeks').dataset['height'] = String(drawn);
      resizes.draw();
      get('.weeks').dataset['height'] = String(next);
    }

    it('glides the days from how tall they were to a month of more weeks', async () => {
      await onMonth('2026-07', FIVE_WEEKS, SIX_WEEKS);

      await click(get('button[aria-label="Mes siguiente"]'));

      const window = get('.window');
      expect(window.style.height).toBe(`${String(FIVE_WEEKS)}px`);
      clock.advance(200);
      expect(parseFloat(window.style.height)).toBeGreaterThan(FIVE_WEEKS);
      expect(parseFloat(window.style.height)).toBeLessThan(SIX_WEEKS);
      clock.advance(200);
      expect(window.style.height).toBe('');
      expect(window.style.clipPath).toBe('');
    });

    it('cuts none of the days at their moving edge: they show down to the card’s', async () => {
      await onMonth('2026-07', FIVE_WEEKS, SIX_WEEKS);

      await click(get('button[aria-label="Mes siguiente"]'));

      expect(get('.window').style.clipPath).not.toBe('');
      expect(get('.strip').style.clipPath).toBe('');
    });

    it('glides them to a month of fewer weeks', async () => {
      await onMonth('2026-08', SIX_WEEKS, FIVE_WEEKS);

      await click(get('button[aria-label="Mes siguiente"]'));

      expect(get('.window').style.height).toBe(`${String(SIX_WEEKS)}px`);
    });

    it('glides them back to the month before', async () => {
      await onMonth('2026-08', SIX_WEEKS, FIVE_WEEKS);

      await click(get('button[aria-label="Mes anterior"]'));

      expect(get('.window').style.height).toBe(`${String(SIX_WEEKS)}px`);
    });

    it('leaves them still between months of as many weeks', async () => {
      await onMonth('2026-06', FIVE_WEEKS, FIVE_WEEKS);

      await click(get('button[aria-label="Mes siguiente"]'));

      expect(get('.window').style.height).toBe('');
      expect(get('.window').style.clipPath).toBe('');
    });
  });

  describe('what a reading tells', () => {
    function told(): HTMLElement | null {
      return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        '.told app-notice-box',
      );
    }

    it('unfolds over the calendar as it comes', async () => {
      await render();

      fixture.componentInstance.notices.set([UNCLEAR]);
      await fixture.whenStable();

      expect(told()?.style.height).toBe('0px');
      clock.advance(400);
      expect(told()?.getAttribute('style') ?? '').toBe('');
    });

    it('folds as its cross closes it, telling what it told until it has gone', async () => {
      await render((host) => {
        host.notices.set([UNCLEAR]);
      });
      expect(told()?.getAttribute('style') ?? '').toBe('');

      await click(get('.told button[aria-label="Cerrar aviso"]'));

      expect(fixture.componentInstance.notices()).toEqual([]);
      expect(told()?.textContent).toContain(UNCLEAR.text);
      clock.advance(400);
      await vi.waitFor(() => {
        expect(told()).toBeNull();
      });
    });
  });
});
