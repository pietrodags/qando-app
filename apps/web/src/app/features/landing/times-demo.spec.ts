import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslocoService } from '@jsverse/transloco';
import { type Box, drawBoxes, translated } from '../../../test/drawn-boxes';
import { type TestScreen, installTestScreen } from '../../../test/media-queries';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { DemoCard, type Turn } from './demo-card';
import { TimesDemo } from './times-demo';

const TOUCH = '(hover: none), (pointer: coarse)';
const WIDE = '(min-width: 650px)';

const PLAYED_MS = 60_000;
const FRAME_MS = 100;
const COLUMN = 100;
const ROW = 20;
const HOURS_TOP = 100;

@Component({
  imports: [DemoCard, TimesDemo],
  template: `<app-demo-card [turn]="turn()"><app-times-demo /></app-demo-card>`,
})
class Host {
  readonly turn = signal<Turn>('rest');
}

describe('TimesDemo', () => {
  let screen: TestScreen;
  let fixture: ComponentFixture<Host>;
  let card: DemoCard;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00') });
    drawBoxes(boxOf);
    // Fewer frames than a screen's: at each one the hand asks jsdom for a lot.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) =>
      window.setTimeout(frame, FRAME_MS),
    );
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(clearTimeout);
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function boxOf(element: Element): Box | null {
    const column = element.closest('.column');
    if (column === null) return boxAround(element);
    const left =
      (placeIn(column) - Number(one('.strip').style.getPropertyValue('--first'))) * COLUMN;
    const row = element.closest('.row');
    if (row === null) {
      if (element === column) return [left, 0, COLUMN, 700];
      if (element.matches('app-column-header')) return [left, 0, COLUMN, 40];
      if (element.matches('.pill-view')) return [left, 620, COLUMN, 20];
      return element.matches('.well, .hours') ? [left, HOURS_TOP, COLUMN, 24 * ROW] : null;
    }
    const top = HOURS_TOP + placeIn(row) * ROW;
    if (element === row) return [left, top, COLUMN, ROW];
    if (element.matches('.time')) return [left + 20, top, 60, ROW];
    if (element.matches('.later')) return [left + 80, top, 20, ROW];
    return element.matches('.save') ? [left + 85, top + 15, 15, 5] : null;
  }

  function boxAround(element: Element): Box | null {
    if (element.matches('.pointer')) return translated(element);
    if (element.matches('.window')) return [0, 0, 3 * COLUMN, 700];
    if (element.matches('[way="back"] .arrow')) return [-20, 0, 20, 40];
    if (element.matches('[way="forward"] .arrow')) return [3 * COLUMN, 0, 20, 40];
    return element.matches('.adder') ? [0, 720, 20, 20] : null;
  }

  function placeIn(element: Element): number {
    return Array.from(element.parentElement!.children).indexOf(element);
  }

  function show(matching: Record<string, boolean> = {}): void {
    screen = installTestScreen(matching);
    TestBed.configureTestingModule({ providers: [provideI18n()] });
    fixture = TestBed.createComponent(Host);
    card = fixture.debugElement.query(By.directive(DemoCard)).componentInstance as DemoCard;
    fixture.detectChanges();
    fixture.detectChanges();
  }

  async function playUntil(there: () => boolean): Promise<void> {
    fixture.componentInstance.turn.set('play');
    for (let passed = 0; passed < PLAYED_MS && !there(); passed += FRAME_MS) {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(FRAME_MS);
    }
    fixture.detectChanges();
  }

  function all(selector: string, within: Element = fixture.nativeElement as Element) {
    return [...within.querySelectorAll<HTMLElement>(selector)];
  }

  function one(selector: string): HTMLElement {
    return all(selector)[0]!;
  }

  function columns(): HTMLElement[] {
    return all('.column');
  }

  function names(): (string | null)[] {
    return all('app-hour-column').map((column) => column.getAttribute('aria-label'));
  }

  function marked(): string[][] {
    return columns().map((column) =>
      all('.row.marked:not(.edited) .time', column).map(
        (time) => time.getAttribute('aria-label') ?? '',
      ),
    );
  }

  function saved(): string[][] {
    return columns().map((column) =>
      all('.pill-view .label', column).map(({ textContent }) => textContent.replace(/\s+/g, '')),
    );
  }

  function says(): string {
    return TestBed.inject(TranslocoService).translate(`landing.tour.steps.times.${card.says()}`);
  }

  function played(): boolean {
    return saved()[3]?.[0] === '13:30→16:00';
  }

  function expectPlayed(): void {
    expect(saved()).toEqual([[], ['10:00→13:00'], ['12:00'], ['13:30→16:00']]);
    expect(marked()).toEqual([
      ['9:00', '11:00'],
      [12, 13, 14, 15].map((hour): unknown =>
        expect.stringMatching(new RegExp(`^${hour}:00.*12:00.*15:00`)),
      ),
      ['12:30'],
      [],
    ]);
  }

  it.each([
    ['the third of three columns', {}, 2],
    ['the last of four', { [WIDE]: true }, 3],
  ])('shows at rest an hour on four days of next month, on %s', (_, matching, place) => {
    show(matching);

    expect(names()).toEqual([
      'miércoles, 6 de enero',
      'viernes, 8 de enero',
      'miércoles, 20 de enero',
      'viernes, 22 de enero',
    ]);
    expect(marked()).toEqual([0, 1, 2, 3].map((at) => (at === place ? ['10:00'] : [])));
  });

  it('keeps the hour on the last column on screen when another number of them fits', () => {
    show();

    screen.set(WIDE, true);
    fixture.detectChanges();

    expect(marked()).toEqual([[], [], [], ['10:00']]);
  });

  it.each([
    ['a mouse', {}],
    ['a finger', { [TOUCH]: true }],
  ])(
    'marks hours, saves some, drags over them and moves them by quarters, with %s',
    async (_, m) => {
      show(m);

      await playUntil(played);

      expectPlayed();
    },
  );

  it('says what its hand does, before it does it', async () => {
    show({ [TOUCH]: true });
    const said: unknown[] = [];
    let phrase = '';
    await playUntil(() => {
      if (says() !== phrase) {
        phrase = says();
        said.push([phrase, marked().map(({ length }) => length), saved().flat()]);
      }
      return played();
    });

    // With the hours marked in each column and the times saved by then; the first, at rest yet.
    expect(said).toEqual([
      ['Afina las horas', [0, 0, 1, 0], []],
      ['Cada día, las suyas', [2, 0, 0, 0], []],
      ['Ajusta al cuarto de hora', [2, 4, 0, 0], ['10:00→13:00', '12:00']],
      ['Edita lo guardado', [2, 4, 1, 0], ['10:00→13:00', '12:00', '13:00→16:00']],
    ]);
  });

  it.each([
    [
      'two columns',
      { '(max-width: 319.98px)': true },
      [
        [0, 1],
        [1, 2],
        [1, 2],
        [2, 3],
      ],
    ],
    [
      'three',
      {},
      [
        [0, 1, 2],
        [0, 1, 2],
        [0, 1, 2],
        [1, 2, 3],
      ],
    ],
    [
      'four',
      { [WIDE]: true },
      [
        [0, 1, 2, 3],
        [0, 1, 2, 3],
        [0, 1, 2, 3],
        [0, 1, 2, 3],
      ],
    ],
  ])('tells the same with less motion, in slides, with %s on screen', async (_, matching, on) => {
    show({ ...matching, '(prefers-reduced-motion: reduce)': true });
    fixture.componentInstance.turn.set('play');
    const passed: unknown[] = [];
    const onScreen: number[][] = [];
    for (let slide = 0; slide < 5; slide++) {
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(1500);
      fixture.detectChanges();
      passed.push([
        says(),
        marked().map((hours) => hours.map((hour) => hour.split(',')[0])),
        saved().flat(),
        all('.row.edited .time').map(({ textContent }) => textContent.trim()),
      ]);
      onScreen.push(columns().flatMap(({ inert }, place) => (inert ? [] : [place])));
      await vi.advanceTimersByTimeAsync(1500);
    }

    const morning = ['9:00', '11:00'];
    const over = ['12:00', '13:00', '14:00', '15:00'];
    const first = ['Afina las horas', [morning, [], [], []], [], []];
    expect(passed).toEqual([
      first,
      ['Cada día, las suyas', [morning, over, [], []], ['10:00→13:00', '12:00'], []],
      ['Ajusta al cuarto de hora', [morning, over, ['12:30'], []], ['10:00→13:00', '12:00'], []],
      [
        'Edita lo guardado',
        [morning, over, ['12:30'], []],
        ['10:00→13:00', '12:00', '13:00→16:00'],
        ['13:00', '14', '15', '16:00'],
      ],
      first,
    ]);
    expect(onScreen).toEqual([...on, on[0]]);
  });

  it('shows what was shown on fewer columns when its slide is of more', async () => {
    show({ '(prefers-reduced-motion: reduce)': true });
    fixture.componentInstance.turn.set('play');
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(3000);
    fixture.detectChanges();
    const before = marked();

    screen.set(WIDE, true);
    fixture.detectChanges();

    expect(marked()).toEqual(before);
  });

  it('keeps its hours as it plays when another number of columns fits', async () => {
    show();
    await playUntil(() => marked()[0]?.length === 2);

    screen.set(WIDE, true);
    fixture.detectChanges();

    expect(marked()).toEqual([['9:00', '11:00'], [], [], []]);
  });

  it('goes on with its edit when the visitor presses the page', async () => {
    show({ [TOUCH]: true });
    let pressed = 0;
    await playUntil(() => {
      const label = saved()[3]?.[0];
      if (all('.row.edited').length > 0 && label === ['13:00→16:00', '13:15→16:00'][pressed]) {
        pressed++;
        document.body.click();
        fixture.detectChanges();
        expect(all('.row.edited')).not.toEqual([]);
      }
      return played();
    });

    expect(pressed).toBe(2);
    expectPlayed();
  });

  it('asks again for the "+" that a tap of the visitor took away', async () => {
    show({ [TOUCH]: true });
    let tapped = false;
    await playUntil(() => {
      if (!tapped && all('.save.offered').length > 0) {
        tapped = true;
        document.body.click();
      }
      return played();
    });

    expect(tapped).toBe(true);
    expectPlayed();
  });

  it('starts again from no hour, on the first columns', async () => {
    show();
    await playUntil(played);
    await playUntil(() => !played());

    expect(marked()).toEqual([[], [], [], []]);
    expect(saved()).toEqual([[], [], [], []]);
    expect(columns().map(({ inert }) => inert)).toEqual([false, false, false, true]);
  });
});
