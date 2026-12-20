import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { type TestPage, installTestPage, removeTestPage } from '../../../test/page-height';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { installMotionClock } from '../../../test/motion-clock';
import { Motion } from '../../shared/ui/motion';
import { restoreWindow, setWindow } from '../../../test/window-values';
import { type DateSelection, NO_DATES } from './date-selection';
import type { DayTime, DayTimes } from './day-times';
import { PartHandover } from './part-handover';
import type { StepFinish } from '../../shared/ui/step-pager';
import { WizardSummary } from './wizard-summary';
import offerStyles from './save-offer.scss' with { loader: 'text' };

const WIDE = '(min-width: 650px)';
const NO_MOUSE = '(hover: none), (pointer: coarse)';

const SATURDAY = '2026-06-20';
const SUNDAY = '2026-06-21';

const STRIDE = 120;

const ARROW_RIGHT = 'M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3';
const CHECK = 'm4.5 12.75 6 6 9-13.5';
const CHEVRON_UP = 'm4.5 15.75 7.5-7.5 7.5 7.5';

function precedes(one: Node, other: Node): boolean {
  return (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}
function counterOverArrows(step: Element): boolean {
  const [window, counter, arrows] = ['.window', 'app-option-counter', 'app-step-pager'].map(
    (selector) => step.querySelector(selector),
  );
  if (!window || !counter || !arrows) return false;
  return (
    precedes(window, counter) && precedes(counter, arrows) && !counter.closest('app-save-offer')
  );
}

function at(time: string): DayTime {
  return { kind: 'single', at: time };
}

function withTimes(times: Record<string, Partial<DayTimes>> = {}): DateSelection {
  const whole = Object.entries(times).map(([date, each]) => [
    date,
    { marked: [], saved: [], ...each },
  ]);
  return {
    ...NO_DATES,
    timed: true,
    singles: [SATURDAY, SUNDAY],
    saved: [{ start: '2026-06-24', end: '2026-06-26' }],
    times: Object.fromEntries(whole) as Record<string, DayTimes>,
  };
}

function days(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `2026-06-${String(20 + index)}`);
}

@Component({
  imports: [WizardSummary],
  template: `
    <p class="elsewhere">Fuera del paso</p>
    <div class="card">
      <app-wizard-summary
        [(selection)]="selection"
        [finish]="finish()"
        (next)="nexts = nexts + 1"
      />
    </div>
  `,
})
class Host {
  readonly selection = signal<DateSelection>(NO_DATES);
  readonly finish = signal<StepFinish | null>(null);
  nexts = 0;
}

describe('SaveOffer', () => {
  it('styles the row of the "+" button only with design tokens', () => {
    expect(literalValues(offerStyles)).toEqual([]);
  });
});

describe('WizardSummary, correcting a column', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('column')) {
        const place = [...(this.parentElement?.children ?? [])].indexOf(this);
        return { left: 16 + place * STRIDE } as DOMRect;
      }
      return { left: 0, top: 0, bottom: 0, height: 0 } as DOMRect;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function render(
    selection: DateSelection,
    noMouse = false,
    {
      left = false,
      narrow = false,
      animated = false,
    }: { left?: boolean; narrow?: boolean; animated?: boolean } = {},
  ): Promise<void> {
    installTestScreen({ [WIDE]: !narrow, [NO_MOUSE]: noMouse });
    // A part that leaves is held on the page by Angular's leave animations, off in tests by
    // default.
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideI18n()],
      animationsEnabled: animated,
    });
    if (left) TestBed.inject(PartHandover).leave();
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.selection.set(selection);
    await fixture.whenStable();
  }

  function step(): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-wizard-summary')!;
  }

  function current(): DateSelection {
    return fixture.componentInstance.selection();
  }

  function list(name: string): HTMLElement | null {
    return step().querySelector<HTMLElement>(`ul[role="list"][aria-label="${name}"]`);
  }

  function open(): (string | null)[] {
    return [...step().querySelectorAll('app-hour-column')].map((column) =>
      column.getAttribute('aria-label'),
    );
  }

  function edits(): (string | null)[] {
    return [...step().querySelectorAll<HTMLButtonElement>('button.edit')].map((button) =>
      button.getAttribute('aria-label'),
    );
  }

  function edit(name: string): HTMLButtonElement {
    return step().querySelector<HTMLButtonElement>(`button.edit[aria-label="Editar ${name}"]`)!;
  }

  function forward(): HTMLButtonElement {
    return step().querySelector<HTMLButtonElement>('app-step-pager button:last-of-type')!;
  }

  function forwardIcon(): string | null {
    return forward().querySelector('path')?.getAttribute('d') ?? null;
  }

  function hour(time: string): HTMLButtonElement {
    const found = [...step().querySelectorAll<HTMLButtonElement>('button.time')].find(
      (each) => each.textContent.trim() === time,
    );
    if (!found) throw new Error(`No hour shows ${time}`);
    return found;
  }

  function arrow(name: string): HTMLButtonElement {
    return step().querySelector<HTMLButtonElement>(
      `:is(app-step-pager, app-column-arrow) button[aria-label="${name}"]`,
    )!;
  }

  function heard(name: string): string[] {
    return [...(list(name)?.querySelectorAll('li') ?? [])].map((item) => {
      const hidden = item.querySelector('.visually-hidden') ?? item;
      return hidden.textContent.trim();
    });
  }

  async function click(target: Element): Promise<void> {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await fixture.whenStable();
  }

  async function escape(): Promise<void> {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
  }

  async function focused(): Promise<Element | null> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    return document.activeElement;
  }

  it('asks "¿Confirmas?", with a mouse and without one', async () => {
    await render(withTimes());
    expect(step().querySelector('.question')?.textContent.trim()).toBe('¿Confirmas?');

    fixture.destroy();
    TestBed.resetTestingModule();
    await render(withTimes(), true);

    expect(step().querySelector('.question')?.textContent.trim()).toBe('¿Confirmas?');
  });

  it('has an "Editar" for each column of a date of its own, heard with its day, and none for a range of days', async () => {
    await render(withTimes());

    expect(edits()).toEqual(['Editar sábado, 20 de junio', 'Editar domingo, 21 de junio']);
    expect(edit('sábado, 20 de junio').textContent.trim()).toBe('Editar');
    expect(open()).toEqual([]);
  });

  it('opens a column of a date pressed anywhere on it, in place: the times step’s column of its day, the others as they were', async () => {
    await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }));

    await click(list('sábado, 20 de junio')!.querySelector('li')!);

    expect(open()).toEqual(['sábado, 20 de junio']);
    expect(list('sábado, 20 de junio')).toBeNull();
    expect(list('domingo, 21 de junio')).not.toBeNull();
    expect(list('miércoles, 24 de junio a viernes, 26 de junio')).not.toBeNull();
    expect(hour('18:00').closest('.row')?.classList.contains('marked')).toBe(true);
  });

  it('does not open a range of days, which has nothing to correct', async () => {
    await render(withTimes());

    await click(list('miércoles, 24 de junio a viernes, 26 de junio')!.querySelector('li')!);

    expect(open()).toEqual([]);
  });

  it('does not open a long column with its "︿" or "﹀", which only scroll it', async () => {
    // jsdom lays nothing out: a folded box holds more than it shows, as in a browser.
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.style.blockSize === '' ? 0 : 500;
      },
    });
    const twelve = Array.from({ length: 12 }, (_, hour) =>
      at(`${String(hour + 8).padStart(2, '0')}:00`),
    );
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: () => undefined,
    });
    await render(withTimes({ [SATURDAY]: { marked: twelve } }));
    const fold = step().querySelector<HTMLButtonElement>('.fold-arrow:not([disabled])');

    expect(fold?.textContent.trim()).toBe('﹀');
    await click(fold!);
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight');
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');

    expect(open()).toEqual([]);
  });

  it('opens with its "Editar", as the keyboard’s Enter presses it, and the focus goes to the open column', async () => {
    await render(withTimes());

    edit('domingo, 21 de junio').focus();
    await click(edit('domingo, 21 de junio'));

    expect(open()).toEqual(['domingo, 21 de junio']);
    expect((await focused())?.getAttribute('aria-label')).toBe('domingo, 21 de junio');
  });

  it('marks a column opened with its "Editar", which only the keyboard presses, as opened from its hint, and one pressed elsewhere as not', async () => {
    await render(withTimes());
    const fromHint = (): (string | null)[] =>
      [...step().querySelectorAll('.from-hint .open app-hour-column')].map((column) =>
        column.getAttribute('aria-label'),
      );

    await click(edit('domingo, 21 de junio'));
    expect(fromHint()).toEqual(['domingo, 21 de junio']);

    await click(list('sábado, 20 de junio')!.querySelector('li')!);
    expect(open()).toEqual(['sábado, 20 de junio']);
    expect(fromHint()).toEqual([]);

    await escape();
    await click(edit('sábado, 20 de junio'));
    expect(fromHint()).toEqual(['sábado, 20 de junio']);
  });

  it('gives the dates what is corrected in the open column, and shows it once closed', async () => {
    await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }));
    await click(edit('sábado, 20 de junio'));

    await click(hour('18:00'));
    await click(hour('10:00'));

    expect(current().times[SATURDAY]?.marked).toEqual([at('10:00')]);

    await click(forward());

    expect(open()).toEqual([]);
    expect(heard('sábado, 20 de junio')).toEqual(['10:00']);
  });

  it('has only the trash under the open column', async () => {
    await render(withTimes({ [SATURDAY]: { marked: [at('10:00')] } }));
    await click(edit('sábado, 20 de junio'));

    const under = [...step().querySelectorAll('app-hour-column .clear-place button')];
    expect(under.map((button) => button.getAttribute('aria-label'))).toEqual(['Limpiar horarios']);
  });

  it('closes with the step’s arrow forward, a chevron up named "Cerrar la edición" while it is open, without leaving the step, and the focus is back on its "Editar"', async () => {
    await render(withTimes());
    await click(edit('sábado, 20 de junio'));

    expect(forward().getAttribute('aria-label')).toBe('Cerrar la edición');
    expect(forwardIcon()).toBe(CHEVRON_UP);
    await click(forward());

    expect(open()).toEqual([]);
    expect(fixture.componentInstance.nexts).toBe(0);
    expect(await focused()).toBe(edit('sábado, 20 de junio'));
  });

  it('leaves the step with no press of its arrow forward for a moment after the arrow closed a column, as the second press of a double click', async () => {
    await render(withTimes());
    await click(edit('sábado, 20 de junio'));

    await click(forward());
    await click(forward());

    expect(open()).toEqual([]);
    expect(fixture.componentInstance.nexts).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await click(forward());
    expect(fixture.componentInstance.nexts).toBe(1);
  });

  it('has its arrow forward back, "Siguiente", once the column is closed, and leaves the step with it', async () => {
    await render(withTimes());
    await click(edit('sábado, 20 de junio'));
    await escape();

    expect(forward().getAttribute('aria-label')).toBe('Siguiente');
    expect(forwardIcon()).toBe(ARROW_RIGHT);
    await click(forward());

    expect(fixture.componentInstance.nexts).toBe(1);
  });

  it('closes with the chevron up also where its arrow forward is the tick that ends the steps, and has the tick back once closed', async () => {
    await render(withTimes());
    fixture.componentInstance.finish.set({ label: 'Guardar los cambios', busy: false });
    await click(edit('sábado, 20 de junio'));

    expect(forward().getAttribute('aria-label')).toBe('Cerrar la edición');
    expect(forwardIcon()).toBe(CHEVRON_UP);
    await click(forward());

    expect(open()).toEqual([]);
    expect(fixture.componentInstance.nexts).toBe(0);
    expect(forward().getAttribute('aria-label')).toBe('Guardar los cambios');
    expect(forwardIcon()).toBe(CHECK);
  });

  it('opens no column while what its tick set going is under way', async () => {
    await render(withTimes());
    fixture.componentInstance.finish.set({ label: 'Guardar los cambios', busy: true });
    await fixture.whenStable();

    await click(edit('sábado, 20 de junio'));

    expect(open()).toEqual([]);
  });

  it('opens another column pressed instead', async () => {
    await render(withTimes());
    await click(edit('sábado, 20 de junio'));

    await click(list('domingo, 21 de junio')!.querySelector('li')!);

    expect(open()).toEqual(['domingo, 21 de junio']);
    expect(list('sábado, 20 de junio')).not.toBeNull();
  });

  it('stays open with a press inside it, and closes with a press anywhere outside it, keeping what was corrected', async () => {
    await render(withTimes());
    await click(edit('sábado, 20 de junio'));

    await click(hour('11:00'));
    expect(open()).toEqual(['sábado, 20 de junio']);

    await click(list('miércoles, 24 de junio a viernes, 26 de junio')!);
    expect(open()).toEqual([]);

    await click(edit('sábado, 20 de junio'));
    await click(step().querySelector('.question')!);
    expect(open()).toEqual([]);

    await click(edit('sábado, 20 de junio'));
    await click((fixture.nativeElement as HTMLElement).querySelector('.elsewhere')!);
    expect(open()).toEqual([]);
    expect(current().times[SATURDAY]?.marked).toEqual([at('11:00')]);
  });

  it('closes with Escape, keeping what was corrected, and the focus is back on its "Editar"', async () => {
    await render(withTimes());
    await click(edit('domingo, 21 de junio'));
    await click(hour('12:00'));

    await escape();

    expect(open()).toEqual([]);
    expect(current().times[SUNDAY]?.marked).toEqual([at('12:00')]);
    expect(await focused()).toBe(edit('domingo, 21 de junio'));
  });

  it('closes when the chevrons beside the columns move them', async () => {
    await render({ ...NO_DATES, timed: true, singles: days(6) });
    await click(edit('sábado, 20 de junio'));

    await click(arrow('Día siguiente'));

    expect(open()).toEqual([]);
  });

  it('closes when a finger slides the columns sideways', async () => {
    await render({ ...NO_DATES, timed: true, singles: days(6) }, true);
    await click(edit('domingo, 21 de junio'));
    const column = step().querySelector<HTMLElement>('.column');
    const touch = (type: string, x?: number): void => {
      const touches = x === undefined ? [] : [{ identifier: 1, clientX: x, clientY: 300 }];
      const event = new Event(type, { bubbles: true, cancelable: true });
      column?.dispatchEvent(Object.assign(event, { touches }));
    };

    touch('touchstart', 300);
    touch('touchmove', 180);
    touch('touchend');
    await fixture.whenStable();

    expect(open()).toEqual([]);
  });

  it('marks nothing that would add an option once the event takes no more', async () => {
    // Saturday's time and Sunday are two options: 58 saved ranges fill the event (`MAX_OPTIONS`).
    const saved = Array.from({ length: 58 }, (_, day) => ({
      start: '2026-07-01',
      end: new Date(Date.UTC(2026, 6, 2 + day)).toISOString().slice(0, 10),
    }));
    await render({ ...withTimes({ [SATURDAY]: { marked: [at('09:00')] } }), saved });
    await click(edit('sábado, 20 de junio'));

    await click(hour('10:00'));

    expect(current().times[SATURDAY]?.marked).toEqual([at('09:00')]);
  });

  it('shows, with a mouse, no "+" of the open column until the mouse comes to its time', async () => {
    await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }));
    await click(edit('sábado, 20 de junio'));

    expect(step().querySelectorAll('button.save.offered')).toHaveLength(0);
  });

  describe('while a saved time is edited from its pill', () => {
    async function editing(noMouse = false): Promise<void> {
      await render(withTimes({ [SATURDAY]: { saved: [at('18:00')] } }), noMouse);
      await click(edit('sábado, 20 de junio'));
      await click(step().querySelector('app-saved-pills button.pill-view')!);
      await click(step().querySelector('button[aria-label="18:00, quince minutos después"]')!);
    }

    it('keeps the edit when the arrow forward closes the column', async () => {
      await editing();

      await click(forward());

      expect(open()).toEqual([]);
      expect(current().times[SATURDAY]?.saved).toEqual([at('18:15')]);
    });

    it('keeps the edit when a finger slides the columns away', async () => {
      await editing(true);
      const column = step().querySelector<HTMLElement>('.column');
      const touch = (type: string, x?: number): void => {
        const touches = x === undefined ? [] : [{ identifier: 1, clientX: x, clientY: 300 }];
        const event = new Event(type, { bubbles: true, cancelable: true });
        column?.dispatchEvent(Object.assign(event, { touches }));
      };

      touch('touchstart', 300);
      touch('touchmove', 180);
      touch('touchend');
      await fixture.whenStable();

      expect(open()).toEqual([]);
      expect(current().times[SATURDAY]?.saved).toEqual([at('18:15')]);
    });

    it('undoes the edit with a first Escape, the column still open, and closes it with the next', async () => {
      await editing();

      await escape();

      expect(open()).toEqual(['sábado, 20 de junio']);
      expect(current().times[SATURDAY]?.saved).toEqual([at('18:00')]);

      await escape();

      expect(open()).toEqual([]);
    });

    it('closes with one Escape again once the column has closed and opened', async () => {
      await editing();
      await click(forward());
      await click(edit('sábado, 20 de junio'));

      await escape();

      expect(open()).toEqual([]);
    });
  });

  describe('without a mouse', () => {
    function adder(): HTMLButtonElement | null {
      return step().querySelector<HTMLButtonElement>('button.adder');
    }

    it('has the row of the "+" button only while a column is open', async () => {
      await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }), true);
      expect(step().querySelector('.tools')).toBeNull();

      await click(edit('sábado, 20 de junio'));

      expect(step().querySelector('.tools')).not.toBeNull();
      expect(adder()).not.toBeNull();
    });

    it('has the options counter in the middle of that row while it is there, over the arrows otherwise', async () => {
      await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }), true);
      expect(counterOverArrows(step())).toBe(true);

      await click(edit('sábado, 20 de junio'));

      expect(step().querySelectorAll('app-option-counter')).toHaveLength(1);
      expect(step().querySelector('app-save-offer app-option-counter')).not.toBeNull();
    });

    it('has no "+" button in the row while the open column has no marked time', async () => {
      await render(withTimes({ [SUNDAY]: { saved: [at('20:00')] } }), true);
      await click(edit('domingo, 21 de junio'));

      expect(step().querySelector('.tools')).not.toBeNull();
      expect(adder()).toBeNull();
    });

    it('carries the row of the "+" button with the arrows while the card glides as a column opens', async () => {
      const clock = installMotionClock();
      onTestFinished(() => {
        clock.uninstall();
      });
      await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }), true, { animated: true });
      await TestBed.inject(Motion).load();

      await click(edit('sábado, 20 de junio'));

      // jsdom lays nothing out: the row and the arrows are where they are, carried by nothing.
      const carried = (selector: string): string | undefined =>
        step().querySelector<HTMLElement>(selector)?.style.translate;
      expect([carried('app-save-offer'), carried('app-step-pager')]).toEqual([
        '0px 0px',
        '0px 0px',
      ]);
    });

    it('shows the "+" of the open column with the button, which leaves it open, and a "+" saves its time', async () => {
      await render(withTimes({ [SATURDAY]: { marked: [at('18:00')] } }), true);
      await click(edit('sábado, 20 de junio'));

      await click(adder()!);

      expect(open()).toEqual(['sábado, 20 de junio']);
      const plus = step().querySelector<HTMLButtonElement>('button.save.offered');
      expect(plus).not.toBeNull();

      await click(plus!);

      expect(current().times[SATURDAY]).toEqual({ marked: [], saved: [at('18:00')] });
      expect(open()).toEqual(['sábado, 20 de junio']);
    });
  });

  describe('on a narrow screen', () => {
    const ROW = 35;
    const GAP = 6;
    const LIST_TOP = 400;
    let below: number;

    beforeEach(() => {
      below = 100;
      const height = (list: HTMLElement): number => {
        const set = Number.parseFloat(list.style.blockSize);
        return Number.isNaN(set) ? 24 * ROW + 23 * GAP : set;
      };
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        const list = this.parentElement;
        return list?.classList.contains('hours')
          ? LIST_TOP + [...list.children].indexOf(this) * (ROW + GAP)
          : 0;
      });
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.parentElement?.classList.contains('hours') ? ROW : 0;
      });
      const placed = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
      const columns = placed.getMockImplementation();
      placed.mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('hours')) {
          return { top: LIST_TOP, bottom: LIST_TOP + height(this) } as DOMRect;
        }
        if (this.classList.contains('card')) {
          const lists = [...document.querySelectorAll<HTMLElement>('.hours')];
          return { bottom: LIST_TOP + Math.max(0, ...lists.map(height)) + below } as DOMRect;
        }
        return columns?.call(this) ?? new DOMRect();
      });
      setWindow('innerHeight', () => 800);
      HTMLElement.prototype.scrollTo = () => {};
    });

    afterEach(() => {
      restoreWindow();
    });

    it('gives the column it opens, in the render that opens it, the hours that leave the card on screen', async () => {
      await render(withTimes(), false, { narrow: true });

      await click(edit('sábado, 20 de junio'));

      // 800 − 10 − 400 − 100 leaves 290 px: seven hours.
      const hours = step().querySelector<HTMLElement>('app-hour-column .hours');
      expect(hours?.style.blockSize).toBe(`${String(7 * ROW + 6 * GAP)}px`);
    });

    it('measures them again in the render in which what goes below the hours changes, as a time is deleted', async () => {
      await render(withTimes(), false, { narrow: true });
      await click(edit('sábado, 20 de junio'));

      below = 60;
      fixture.componentInstance.selection.update((selection) => ({ ...selection, times: {} }));
      await fixture.whenStable();

      const hours = step().querySelector<HTMLElement>('app-hour-column .hours');
      expect(hours?.style.blockSize).toBe(`${String(8 * ROW + 7 * GAP)}px`);
    });

    it('keeps the place of the open column’s trash whatever the room, counted in what goes below the hours', async () => {
      await render(withTimes(), false, { narrow: true });

      await click(edit('sábado, 20 de junio'));

      // 290 px hold seven hours, 281 px, and spare less than the trash's 40 px.
      const hours = step().querySelector<HTMLElement>('app-hour-column .hours');
      expect(hours?.style.blockSize).toBe(`${String(7 * ROW + 6 * GAP)}px`);
      expect(step().querySelector('app-hour-column')?.classList.contains('kept')).toBe(true);
    });
  });

  describe('the page it keeps', () => {
    let pageHeight: TestPage;

    beforeEach(() => {
      pageHeight = installTestPage(120, 800);
    });

    afterEach(() => {
      removeTestPage();
    });

    it('keeps nothing without times whose place it took', async () => {
      await render(withTimes());

      expect(pageHeight.kept()).toBeNull();
    });

    it('keeps the page as tall as was seen of it when it takes the place of the times, also with a column open, until it goes', async () => {
      await render(withTimes(), false, { left: true });
      expect(pageHeight.kept()).toBe(920);

      await click(edit('sábado, 20 de junio'));
      expect(pageHeight.kept()).toBe(920);

      fixture.destroy();
      expect(pageHeight.kept()).toBeNull();
    });
  });
});
