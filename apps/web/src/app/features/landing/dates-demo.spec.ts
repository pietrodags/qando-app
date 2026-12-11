import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslocoService } from '@jsverse/transloco';
import { type Box, drawBoxes, translated } from '../../../test/drawn-boxes';
import { installTestScreen } from '../../../test/media-queries';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { DatesDemo } from './dates-demo';
import { DemoCard, type Turn } from './demo-card';

const PLAYED_MS = 12_000;
const FRAME_MS = 20;

@Component({
  imports: [DatesDemo, DemoCard],
  template: `<app-demo-card [turn]="turn()"><app-dates-demo /></app-demo-card>`,
})
class Host {
  readonly turn = signal<Turn>('rest');
}

describe('DatesDemo', () => {
  let fixture: ComponentFixture<Host>;
  let card: DemoCard;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00') });
    drawBoxes(boxOf);
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function boxOf(element: Element): Box | null {
    if (element.matches('.pointer')) return translated(element);
    if (element.matches('app-switch .track')) return [0, 500, 40, 20];
    if (element.matches('.adder')) return [100, 500, 40, 20];
    const date = element.closest('.cell')?.querySelector<HTMLElement>('[data-date]')?.dataset[
      'date'
    ];
    if (date === undefined) return null;
    const day = Number(date.slice(-2));
    const [left, top] = [(day % 7) * 50, Math.floor(day / 7) * 50];
    if (element.matches('.day')) return [left, top, 40, 40];
    return element.matches('.save') ? [left + 30, top + 30, 15, 15] : null;
  }

  function show(touch = false, lessMotion = false): void {
    installTestScreen({
      '(hover: none), (pointer: coarse)': touch,
      '(prefers-reduced-motion: reduce)': lessMotion,
    });
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    fixture = TestBed.createComponent(Host);
    card = fixture.debugElement.query(By.directive(DemoCard)).componentInstance as DemoCard;
    fixture.detectChanges();
  }

  async function play(meanwhile: () => void = () => undefined): Promise<void> {
    fixture.componentInstance.turn.set('play');
    for (let passed = 0; passed < PLAYED_MS; passed += FRAME_MS) {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(FRAME_MS);
      meanwhile();
      if (timed()?.checked) return;
    }
  }

  function all(selector: string): HTMLElement[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(selector)];
  }

  function marked(): string[] {
    return all('.day.marked').map(({ dataset }) => dataset['date'] ?? '');
  }

  function timed(): HTMLInputElement | undefined {
    return all('app-switch input')[0] as HTMLInputElement | undefined;
  }

  function says(): string {
    return TestBed.inject(TranslocoService).translate(`landing.tour.steps.dates.${card.says()}`);
  }

  const MARKED_IN_PLAY = [
    '2027-01-06',
    '2027-01-08',
    '2027-01-14',
    '2027-01-15',
    '2027-01-16',
    '2027-01-17',
  ];

  it('shows at rest some days in a row of next month', () => {
    show();

    expect(all('.month')[0]?.textContent).toBe('Enero 2027');
    expect(marked()).toEqual(['2027-01-07', '2027-01-08', '2027-01-09']);
  });

  it.each([
    ['a mouse', false],
    ['a finger', true],
  ])('marks days, saves a range and drags another over it, with %s', async (_, touch) => {
    show(touch);
    await play();
    fixture.detectChanges();

    expect(timed()?.checked).toBe(true);
    expect(marked()).toEqual(MARKED_IN_PLAY);
    expect(
      all('.pill-view').map(({ textContent }) => textContent.replace(/\s+/g, ' ').trim()),
    ).toEqual([expect.stringMatching(/12.*15/)]);
  });

  it('says what its hand does, before it does it', async () => {
    show();
    const said: [string, number, number][] = [];
    await play(() => {
      const phrase = says();
      if (phrase !== said.at(-1)?.[0])
        said.push([phrase, marked().length, all('.pill-view').length]);
    });

    expect(said).toEqual([
      ['Propón los días', 0, 0],
      ['Arrastra para un rango', 2, 0],
      ['Guárdalo y solapa otro', 6, 0],
      ['Añade horas si quieres', 6, 1],
    ]);
  });

  it.each([
    ['a mouse', false],
    ['a finger', true],
  ])('tells the same with less motion, in slides, with %s', async (_, touch) => {
    show(touch, true);
    fixture.componentInstance.turn.set('play');
    const passed: unknown[] = [];
    for (let slide = 0; slide < 5; slide++) {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(1500);
      fixture.detectChanges();
      passed.push([
        says(),
        marked().map((date) => Number(date.slice(-2))),
        all('.offering .save').length,
        all('.pill-view').map(({ textContent }) => textContent.replace(/\D+/g, ' ').trim()),
        timed()?.checked ?? false,
      ]);
      await vi.advanceTimersByTimeAsync(1500);
    }

    const alone = ['Propón los días', [6, 8], 0, [], false];
    expect(passed).toEqual([
      alone,
      ['Arrastra para un rango', [6, 8, 12, 13, 14, 15], 1, [], false],
      ['Guárdalo y solapa otro', [6, 8, 14, 15, 16, 17], 0, ['12 15'], false],
      ['Añade horas si quieres', [6, 8, 14, 15, 16, 17], 0, ['12 15'], true],
      alone,
    ]);
  });

  it('marks days of the next month also on a page open since another', async () => {
    show(false, true);
    vi.setSystemTime(new Date('2027-01-10T12:00'));

    fixture.componentInstance.turn.set('rest');
    fixture.componentInstance.turn.set('play');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(marked()).toEqual(['2027-02-03', '2027-02-05']);

    await vi.advanceTimersByTimeAsync(3000);
    fixture.detectChanges();
    expect(all('.offering')).toHaveLength(1);

    fixture.componentInstance.turn.set('rest');
    vi.setSystemTime(new Date('2027-02-10T12:00'));
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(marked()).toEqual(['2027-03-04', '2027-03-05', '2027-03-06']);
    expect(all('.offering')).toEqual([]);
  });

  it('asks again for the "+" that a tap of the visitor took away', async () => {
    show(true);
    let tapped = false;
    await play(() => {
      if (tapped || all('.window.adding').length === 0) return;
      tapped = true;
      document.body.click();
    });
    fixture.detectChanges();

    expect(tapped).toBe(true);
    expect(marked()).toEqual(MARKED_IN_PLAY);
    expect(all('.pill-view')).toHaveLength(1);
  });

  it('starts again from no day', async () => {
    show();
    await play();
    await vi.advanceTimersByTimeAsync(1600);
    fixture.detectChanges();
    expect(marked()).toEqual([]);
    expect(all('.pill-view')).toEqual([]);
  });
});
