import { ChangeDetectorRef, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { REPEAT_DELAY_MS, REPEAT_EVERY_MS } from './hold-repeat';
import { StepPager } from './step-pager';
import pagerStyles from './step-pager.scss' with { loader: 'text' };

const ARROW_LEFT = 'M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18';
const CHEVRON_LEFT = 'M15.75 19.5 8.25 12l7.5-7.5';
const ARROW_RIGHT = 'M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3';
const CHEVRON_RIGHT = 'm8.25 4.5 7.5 7.5-7.5 7.5';
const CHECK = 'm4.5 12.75 6 6 9-13.5';

@Component({
  imports: [StepPager],
  template: `<app-step-pager
    [(page)]="page"
    [pages]="pages()"
    backLabel="Volver al paso 2"
    [turning]="
      turns() ? { previous: 'Días anteriores', next: 'Días siguientes', held: held() } : null
    "
    forwardLabel="Siguiente"
    [forwardIcon]="icon()"
    [busy]="busy()"
    (back)="went.push('back')"
    (forward)="went.push('forward')"
  />`,
})
class Host {
  readonly page = signal(0);
  readonly pages = signal(1);
  readonly icon = signal<'arrow' | 'check'>('arrow');
  readonly turns = signal(true);
  readonly held = signal(false);
  readonly busy = signal(false);
  readonly went: string[] = [];
}

describe('StepPager', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [Host] });
  });

  async function render(pages: number, page = 0): Promise<void> {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.pages.set(pages);
    fixture.componentInstance.page.set(page);
    await fixture.whenStable();
  }

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function buttons(): HTMLButtonElement[] {
    return [...host().querySelectorAll<HTMLButtonElement>('button')];
  }

  function names(): (string | null)[] {
    return buttons().map((button) => button.getAttribute('aria-label'));
  }

  function icons(): (string | null)[] {
    return buttons().map((button) => button.querySelector('path')?.getAttribute('d') ?? null);
  }

  function place(): HTMLElement | null {
    return host().querySelector<HTMLElement>('.place');
  }

  async function press(index: number): Promise<void> {
    buttons()[index]?.click();
    await fixture.whenStable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(pagerStyles)).toEqual([]);
  });

  describe('with a single page', () => {
    it('shows the two arrows of the step and no place among pages', async () => {
      await render(1);

      expect(names()).toEqual(['Volver al paso 2', 'Siguiente']);
      expect(icons()).toEqual([ARROW_LEFT, ARROW_RIGHT]);
      expect(buttons().map((button) => button.type)).toEqual(['button', 'button']);
      expect(buttons().every((button) => button.querySelector('svg[aria-hidden="true"]'))).toBe(
        true,
      );
      expect(place()).toBeNull();
    });

    it('leaves the step with either arrow', async () => {
      await render(1);

      await press(0);
      await press(1);

      expect(fixture.componentInstance.went).toEqual(['back', 'forward']);
      expect(fixture.componentInstance.page()).toBe(0);
    });

    it('draws a tick on the arrow that ends the step when asked to', async () => {
      await render(1);
      fixture.componentInstance.icon.set('check');
      await fixture.whenStable();

      expect(icons()).toEqual([ARROW_LEFT, CHECK]);
    });
  });

  describe('while busy', () => {
    async function renderBusy(pages: number, page: number): Promise<void> {
      await render(pages, page);
      fixture.componentInstance.icon.set('check');
      fixture.componentInstance.busy.set(true);
      await fixture.whenStable();
    }

    it('shows a spinner in place of the tick, keeps its name, and turns the first arrow off', async () => {
      await renderBusy(1, 0);

      expect(names()).toEqual(['Volver al paso 2', 'Siguiente']);
      const [first, second] = buttons();
      expect(first?.disabled).toBe(true);
      expect(second?.disabled).toBe(false);
      expect(second?.querySelector('svg')).toBeNull();
      expect(second?.querySelector('.spinner')?.getAttribute('aria-hidden')).toBe('true');
      expect(first?.querySelector('.spinner')).toBeNull();
    });

    it('neither leaves the step nor turns a page', async () => {
      await renderBusy(3, 2);

      await press(1);
      await press(0);
      fixture.componentInstance.page.set(1);
      await fixture.whenStable();
      await press(1);

      expect(fixture.componentInstance.went).toEqual([]);
      expect(fixture.componentInstance.page()).toBe(1);
    });

    it('acts again once it is over', async () => {
      await renderBusy(1, 0);
      fixture.componentInstance.busy.set(false);
      await fixture.whenStable();

      await press(1);

      expect(fixture.componentInstance.went).toEqual(['forward']);
      expect(icons()).toEqual([ARROW_LEFT, CHECK]);
      expect(buttons()[0]?.disabled).toBe(false);
    });
  });

  describe('with several pages', () => {
    it('goes on to the next page from the first one, and back out of the step', async () => {
      await render(3);

      expect(names()).toEqual(['Volver al paso 2', 'Días siguientes']);
      expect(icons()).toEqual([ARROW_LEFT, CHEVRON_RIGHT]);
      expect(place()?.textContent.trim()).toBe('1 / 3');
      expect(place()?.classList).not.toContain('last');

      await press(1);

      expect(fixture.componentInstance.page()).toBe(1);
      expect(fixture.componentInstance.went).toEqual([]);

      fixture.componentInstance.page.set(0);
      await fixture.whenStable();
      await press(0);

      expect(fixture.componentInstance.page()).toBe(0);
      expect(fixture.componentInstance.went).toEqual(['back']);
    });

    it('moves between pages from a page in the middle', async () => {
      await render(3, 1);

      expect(names()).toEqual(['Días anteriores', 'Días siguientes']);
      expect(icons()).toEqual([CHEVRON_LEFT, CHEVRON_RIGHT]);
      expect(place()?.textContent.trim()).toBe('2 / 3');
      expect(place()?.classList).not.toContain('last');

      await press(0);

      expect(fixture.componentInstance.page()).toBe(0);

      await press(1);
      await press(1);

      expect(fixture.componentInstance.page()).toBe(2);
      expect(fixture.componentInstance.went).toEqual([]);
    });

    it('goes on out of the step from the last page, marked as the last', async () => {
      await render(3, 2);

      expect(names()).toEqual(['Días anteriores', 'Siguiente']);
      expect(icons()).toEqual([CHEVRON_LEFT, ARROW_RIGHT]);
      expect(place()?.textContent.trim()).toBe('3 / 3');
      expect(place()?.classList).toContain('last');

      await press(1);

      expect(fixture.componentInstance.page()).toBe(2);
      expect(fixture.componentInstance.went).toEqual(['forward']);
    });

    it('draws the tick only on the last page', async () => {
      await render(2);
      fixture.componentInstance.icon.set('check');
      await fixture.whenStable();

      expect(icons()).toEqual([ARROW_LEFT, CHEVRON_RIGHT]);

      await press(1);

      expect(icons()).toEqual([CHEVRON_LEFT, CHECK]);
    });
  });

  describe('with pages turned by something else', () => {
    async function renderTurnedElsewhere(pages: number, page: number): Promise<void> {
      await render(pages, page);
      fixture.componentInstance.turns.set(false);
      await fixture.whenStable();
    }

    it('shows the place among the pages, and leaves the step back from a later page', async () => {
      await renderTurnedElsewhere(3, 1);

      expect(names()).toEqual(['Volver al paso 2', 'Siguiente']);
      expect(icons()).toEqual([ARROW_LEFT, ARROW_RIGHT]);
      expect(place()?.textContent.trim()).toBe('2 / 3');
      expect(place()?.classList).not.toContain('last');

      await press(0);

      expect(fixture.componentInstance.page()).toBe(1);
      expect(fixture.componentInstance.went).toEqual(['back']);
    });

    it('leaves the step forward from an earlier page, with its tick when it ends the steps', async () => {
      await renderTurnedElsewhere(3, 0);
      fixture.componentInstance.icon.set('check');
      await fixture.whenStable();

      expect(icons()).toEqual([ARROW_LEFT, CHECK]);

      await press(1);

      expect(fixture.componentInstance.page()).toBe(0);
      expect(fixture.componentInstance.went).toEqual(['forward']);
    });

    it('marks the last page', async () => {
      await renderTurnedElsewhere(3, 2);

      expect(place()?.textContent.trim()).toBe('3 / 3');
      expect(place()?.classList).toContain('last');
    });
  });

  describe('under a pointer', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    async function renderHeld(held: boolean, pages: number, page = 0): Promise<void> {
      await render(pages, page);
      fixture.componentInstance.held.set(held);
      await fixture.whenStable();
      vi.useFakeTimers();
    }

    function fire(type: string, index: number, detail = 0): void {
      buttons()[index]?.dispatchEvent(new MouseEvent(type, { bubbles: true, detail }));
      fixture.detectChanges();
    }

    /** The pointer goes down on an arrow and stays for so many repeats. */
    function hold(index: number, repeats = 0): void {
      fire('pointerdown', index);
      for (let repeat = 0; repeat < repeats; repeat++) {
        vi.advanceTimersByTime(repeat === 0 ? REPEAT_DELAY_MS : REPEAT_EVERY_MS);
        fixture.detectChanges();
      }
    }

    function lift(index: number): void {
      fire('pointerup', index);
      fire('click', index, 1);
    }

    function page(): number {
      return fixture.componentInstance.page();
    }

    function went(): string[] {
      return fixture.componentInstance.went;
    }

    it('turns a page when the press ends, and no more however long it is held', async () => {
      await renderHeld(false, 5, 1);

      hold(1, 4);
      expect(page()).toBe(1);

      lift(1);
      expect(page()).toBe(2);

      hold(0, 4);
      lift(0);
      expect(page()).toBe(1);
    });

    it('leaves the step once, turning no page, however long an arrow is held when something else turns the pages', async () => {
      await renderHeld(true, 3, 1);
      fixture.componentInstance.turns.set(false);
      fixture.detectChanges();

      hold(1, 4);
      lift(1);

      expect(page()).toBe(1);
      expect(went()).toEqual(['forward']);
    });

    describe('when its arrows are to be held', () => {
      it('turns a page as soon as an arrow is pressed, and another at each repeat', async () => {
        await renderHeld(true, 6);

        hold(1);
        expect(page()).toBe(1);

        vi.advanceTimersByTime(REPEAT_DELAY_MS);
        fixture.detectChanges();
        expect(page()).toBe(2);

        vi.advanceTimersByTime(REPEAT_EVERY_MS);
        fixture.detectChanges();
        expect(page()).toBe(3);

        lift(1);
        expect(page()).toBe(3);

        hold(0, 2);
        lift(0);
        expect(page()).toBe(0);
        expect(went()).toEqual([]);
      });

      it('stops on the last page without leaving the step, which takes a new press', async () => {
        await renderHeld(true, 3);

        hold(1, 6);
        expect(page()).toBe(2);
        lift(1);
        expect(went()).toEqual([]);

        hold(1);
        expect(went()).toEqual([]);
        lift(1);
        expect(went()).toEqual(['forward']);
      });

      it('stops on the first page without leaving the step, which takes a new press', async () => {
        await renderHeld(true, 3, 2);

        hold(0, 6);
        expect(page()).toBe(0);
        lift(0);
        expect(went()).toEqual([]);

        hold(0, 6);
        expect(went()).toEqual([]);
        lift(0);
        expect(went()).toEqual(['back']);
      });

      // A busy page runs the repeats that are due one after the other, with nothing drawn between.
      describe('on a page too busy to be drawn again between two repeats', () => {
        it.each([
          ['last', 1, 0, 2],
          ['first', 0, 2, 0],
        ])(
          'stops on the %s page all the same, without leaving the step',
          async (_, arrow, from, to) => {
            await renderHeld(true, 3, from);

            fire('pointerdown', arrow);
            // From here on the pager is not drawn again.
            fixture.debugElement.children[0]?.injector.get(ChangeDetectorRef).detach();
            vi.advanceTimersByTime(REPEAT_DELAY_MS + REPEAT_EVERY_MS * 4);

            expect(page()).toBe(to);
            expect(went()).toEqual([]);
          },
        );
      });
    });
  });
});
