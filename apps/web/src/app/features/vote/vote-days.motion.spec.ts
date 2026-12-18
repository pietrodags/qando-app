import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { Option } from '@qando/contracts';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import type { Answers } from './answers';
import { VoteDays } from './vote-days';

const WIDE = '(min-width: 650px)';

function single(id: string, date: string): Option {
  return { id, dates: { kind: 'single', date }, time: null };
}

function range(id: string, start: string, end: string): Option {
  return { id, dates: { kind: 'range', start, end }, time: null };
}

// July and September 2026 take five weeks from Monday, August six.
const july = single('july', '2026-07-06');
const august = single('august', '2026-08-10');
const september = single('september', '2026-09-14');
/** Two ranges that share days: a chip each under July's calendar. */
const julyOverlaps = [
  range('first', '2026-07-07', '2026-07-10'),
  range('second', '2026-07-08', '2026-07-11'),
];
const augustOverlaps = [
  range('third', '2026-08-04', '2026-08-07'),
  range('fourth', '2026-08-05', '2026-08-08'),
];

@Component({
  imports: [VoteDays],
  template: `<app-vote-days
    [options]="options()"
    [(answers)]="answers"
    [optionsChanged]="optionsChanged()"
  />`,
})
class Host {
  readonly options = signal<readonly Option[]>([july, august, september]);
  readonly answers = signal<Answers>({});
  readonly optionsChanged = signal(false);
}

describe('The motion of the days step', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    installTestScreen({ [WIDE]: true });
    clock = installMotionClock();
    resizes = installResizeObserver();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  async function render(prepare: (host: Host) => void = () => undefined): Promise<void> {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(Host);
    prepare(fixture.componentInstance);
    await fixture.whenStable();
  }

  function find(selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
  }

  function get(selector: string): HTMLElement {
    const found = find(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  async function click(target: HTMLElement): Promise<void> {
    target.click();
    await fixture.whenStable();
  }

  function chipNames(): string[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.chips-block .chip'),
      (chip) => chip.getAttribute('aria-label') ?? '',
    );
  }

  async function nextMonth(): Promise<void> {
    await click(get('button[aria-label="Mes siguiente"]'));
  }

  describe('as the month changes', () => {
    const FIVE_WEEKS = 200;
    const SIX_WEEKS = 240;

    beforeEach(() => {
      installHeights();
    });

    /** Its days drawn `drawn` tall, then as tall as the next month's: `next`. */
    function drawnThen(drawn: number, next: number): void {
      get('.weeks').dataset['height'] = String(drawn);
      resizes.draw();
      get('.weeks').dataset['height'] = String(next);
    }

    it('glides the days from how tall they were to a month of more weeks', async () => {
      await render();
      drawnThen(FIVE_WEEKS, SIX_WEEKS);

      await nextMonth();

      const window = get('.window');
      expect(window.style.height).toBe(`${String(FIVE_WEEKS)}px`);
      clock.advance(200);
      expect(parseFloat(window.style.height)).toBeGreaterThan(FIVE_WEEKS);
      expect(parseFloat(window.style.height)).toBeLessThan(SIX_WEEKS);
      clock.advance(200);
      expect(window.style.height).toBe('');
      expect(window.style.clipPath).toBe('');
    });

    it('changes the days at once, none fading in, and cuts them only at the calendar’s edge', async () => {
      await render();
      drawnThen(FIVE_WEEKS, SIX_WEEKS);

      await nextMonth();

      expect(get('.window').style.clipPath).not.toBe('');
      expect(get('.grid').getAttribute('style') ?? '').toBe('');
      for (const day of (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '.grid > *',
      )) {
        expect(day.style.opacity).toBe('');
      }
    });

    it('glides them to a month of fewer weeks', async () => {
      await render();
      await nextMonth();
      drawnThen(SIX_WEEKS, FIVE_WEEKS);

      await nextMonth();

      expect(get('.window').style.height).toBe(`${String(SIX_WEEKS)}px`);
    });

    it('glides them back to the month before', async () => {
      await render();
      await nextMonth();
      drawnThen(SIX_WEEKS, FIVE_WEEKS);

      await click(get('button[aria-label="Mes anterior"]'));

      expect(get('.window').style.height).toBe(`${String(SIX_WEEKS)}px`);
    });

    it('leaves them still between months of as many weeks', async () => {
      await render((host) => {
        host.options.set([july, september]);
      });
      drawnThen(FIVE_WEEKS, FIVE_WEEKS);

      await nextMonth();

      expect(get('.window').style.height).toBe('');
      expect(get('.window').style.clipPath).toBe('');
    });

    it('glides them as new options come in place of the ones shown', async () => {
      await render((host) => {
        host.options.set([july]);
      });
      drawnThen(FIVE_WEEKS, SIX_WEEKS);

      fixture.componentInstance.options.set([august]);
      await fixture.whenStable();

      expect(get('.window').style.height).toBe(`${String(FIVE_WEEKS)}px`);
    });
  });

  describe('the chips under the calendar', () => {
    it('unfold as a month with chips follows one without', async () => {
      await render((host) => {
        host.options.set([single('june', '2026-06-15'), ...julyOverlaps]);
      });
      expect(find('.chips-block')).toBeNull();

      await nextMonth();

      expect(get('.chips-block').style.height).toBe('0px');
      clock.advance(400);
      expect(get('.chips-block').getAttribute('style') ?? '').toBe('');
    });

    it('fold as a month without chips follows, showing their own month’s until gone', async () => {
      await render((host) => {
        host.options.set([...julyOverlaps, august]);
      });

      await nextMonth();

      expect(chipNames()[0]).toContain('Mar 7 – Vie 10');
      clock.advance(400);
      await vi.waitFor(() => {
        expect(find('.chips-block')).toBeNull();
      });
    });
  });

  describe('the chips of a month after another’s', () => {
    beforeEach(() => {
      installHeights();
    });

    it('glide their well from how tall it was to the next month’s, which change at once', async () => {
      await render((host) => {
        host.options.set([...julyOverlaps, ...augustOverlaps]);
      });
      get('.chips-part').dataset['height'] = '40';
      resizes.draw();
      get('.chips-part').dataset['height'] = '80';

      await nextMonth();

      expect(get('.chips-box').style.height).toBe('40px');
      expect(chipNames()[0]).toContain('Mar 4 – Vie 7');
      for (const chip of (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '.chips > *',
      )) {
        expect(chip.style.opacity).toBe('');
      }
      clock.advance(400);
      expect(get('.chips-box').style.height).toBe('');
    });
  });

  describe('the notice that the options changed', () => {
    it('unfolds above the calendar as it comes', async () => {
      await render();

      fixture.componentInstance.optionsChanged.set(true);
      await fixture.whenStable();

      expect(get('.changed').style.height).toBe('0px');
      clock.advance(400);
      expect(get('.changed').getAttribute('style') ?? '').toBe('');
    });

    it('folds as it goes', async () => {
      await render((host) => {
        host.optionsChanged.set(true);
      });

      fixture.componentInstance.optionsChanged.set(false);
      await fixture.whenStable();

      expect(get('.changed').textContent).toContain('Las opciones han cambiado');
      clock.advance(400);
      await vi.waitFor(() => {
        expect(find('.changed')).toBeNull();
      });
    });
  });
});
