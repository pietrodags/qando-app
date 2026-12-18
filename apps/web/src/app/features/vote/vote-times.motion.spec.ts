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
import { VoteTimes } from './vote-times';

const WIDE = '(min-width: 650px)';

/** One option a day at 19:00 from 1 July: four days a page on a wide screen. */
function days(count: number): Option[] {
  return Array.from({ length: count }, (_, day) => ({
    id: `day-${String(day)}`,
    dates: { kind: 'single', date: `2026-07-${String(day + 1).padStart(2, '0')}` },
    time: { kind: 'single', at: '19:00' },
  }));
}

@Component({
  imports: [VoteTimes],
  template: `<app-vote-times [options]="options" timeZone="Europe/Madrid" [(answers)]="answers" />`,
})
class Host {
  readonly options = days(8);
  readonly answers = signal<Answers>({});
}

describe('The motion of the times step', () => {
  const SHORT = 120;
  const TALL = 300;
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    installTestScreen({ [WIDE]: true });
    clock = installMotionClock();
    resizes = installResizeObserver();
    installHeights();
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  function get(selector: string): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  /** Its columns drawn `drawn` tall, then as tall as the next page's: `next`. */
  function drawnThen(drawn: number, next: number): void {
    get('.frame').dataset['height'] = String(drawn);
    resizes.draw();
    get('.frame').dataset['height'] = String(next);
  }

  async function turn(name: string): Promise<void> {
    get(`button[aria-label="${name}"]`).click();
    await fixture.whenStable();
  }

  it('glides the columns from how tall they were to the next page’s', async () => {
    drawnThen(SHORT, TALL);

    await turn('Días siguientes');

    const window = get('.window');
    expect(window.style.height).toBe(`${String(SHORT)}px`);
    clock.advance(200);
    expect(parseFloat(window.style.height)).toBeGreaterThan(SHORT);
    expect(parseFloat(window.style.height)).toBeLessThan(TALL);
    clock.advance(200);
    expect(window.style.height).toBe('');
    expect(window.style.clipPath).toBe('');
  });

  it('changes the columns at once, none fading in', async () => {
    drawnThen(SHORT, TALL);

    await turn('Días siguientes');

    expect(get('.columns').getAttribute('style') ?? '').not.toContain('opacity');
    for (const column of (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      '.column',
    )) {
      expect(column.style.opacity).toBe('');
    }
  });

  it('glides them back to the page before', async () => {
    await turn('Días siguientes');
    clock.advance(400);
    drawnThen(TALL, SHORT);

    await turn('Días anteriores');

    expect(get('.window').style.height).toBe(`${String(TALL)}px`);
  });
});
