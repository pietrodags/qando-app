import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { Tooltip } from './tooltip';
import tooltipStyles from './tooltip.scss' with { loader: 'text' };

// A 300 px wide container at x = 50, its 1 px border inside; the tooltip is 100 × 30 px.
const CONTAINER = { left: 50, top: 200, width: 300, border: 1 };
const TIP = { width: 100, height: 30 };

@Component({
  imports: [Tooltip],
  template: `<div class="container">
    <button type="button" #day>6</button>
    <app-tooltip [anchor]="day" [placement]="placement()">09:00 • 18:15</app-tooltip>
  </div>`,
})
class Host {
  readonly placement = signal<'above' | 'below' | 'start'>('above');
}

@Component({
  imports: [Tooltip],
  template: `<div class="container">
    <button type="button" #day>6</button>
    <app-tooltip [anchor]="day">09:00 • 18:15</app-tooltip>
  </div>`,
})
class PlainHost {}

@Component({
  imports: [Tooltip],
  template: `<div class="container">
    <span class="group"><button type="button" #day>6</button></span>
    <app-tooltip [anchor]="day">09:00 • 18:15</app-tooltip>
  </div>`,
})
class GroupHost {}

@Component({
  imports: [Tooltip],
  template: `<div class="container">
    <span class="group"><button type="button" #first>6</button></span>
    <span class="group"><button type="button" #second>7</button></span>
    <app-tooltip [anchor]="onSecond() ? second : first">09:00 • 18:15</app-tooltip>
  </div>`,
})
class SwitchHost {
  readonly onSecond = signal(false);
}

describe('Tooltip', () => {
  let fixture: ComponentFixture<Host | PlainHost | GroupHost | SwitchHost>;
  let tooltip: HTMLElement;
  // Where the anchor's centre is, from the page's left edge, and its top.
  const anchor = signal({ centre: 200, top: 300 });

  async function render(
    placement: 'above' | 'below' | 'start' | null = 'above',
    grouped = false,
  ): Promise<void> {
    // `null`: the page names no placement; `grouped`: the anchor is held by an element of its own.
    const created = grouped
      ? TestBed.createComponent(GroupHost)
      : placement === null
        ? TestBed.createComponent(PlainHost)
        : TestBed.createComponent(Host);
    if (created.componentInstance instanceof Host && placement !== null) {
      created.componentInstance.placement.set(placement);
    }
    fixture = created;
    const root = fixture.nativeElement as HTMLElement;
    const container = root.querySelector<HTMLElement>('.container')!;
    const day = root.querySelector<HTMLElement>('button')!;
    tooltip = root.querySelector<HTMLElement>('app-tooltip')!;
    container.getBoundingClientRect = () =>
      ({ left: CONTAINER.left, top: CONTAINER.top }) as DOMRect;
    Object.defineProperty(container, 'clientWidth', { value: CONTAINER.width });
    Object.defineProperty(container, 'clientLeft', { value: CONTAINER.border });
    Object.defineProperty(container, 'clientTop', { value: CONTAINER.border });
    day.getBoundingClientRect = () => {
      const { centre, top } = anchor();
      return { left: centre - 20, width: 40, top, bottom: top + 40, height: 40 } as DOMRect;
    };
    // Its width can change while it is shown: its text's typeface arrives late.
    Object.defineProperty(tooltip, 'offsetWidth', { value: TIP.width, configurable: true });
    Object.defineProperty(tooltip, 'offsetHeight', { value: TIP.height });
    await fixture.whenStable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(tooltipStyles)).toEqual([]);
  });

  it('is a tooltip that shows what it is given', async () => {
    await render();

    expect(tooltip.getAttribute('role')).toBe('tooltip');
    expect(tooltip.textContent.trim()).toBe('09:00 • 18:15');
  });

  it('sits above the anchor, centred on it, with its stem on the anchor', async () => {
    anchor.set({ centre: 200, top: 300 });
    await render();

    // Inside the border: 200 − 50 − 1 = 149 from the container's left; 300 − 200 − 1 − 30 = 69.
    expect(tooltip.style.left).toBe('99px');
    expect(tooltip.style.top).toBe('69px');
    expect(tooltip.style.getPropertyValue('--stem-left')).toBe('50px');
  });

  it('sits below the anchor when asked, its stem pointing up at it', async () => {
    anchor.set({ centre: 200, top: 300 });
    await render('below');

    // The anchor's bottom, 340, inside the border: 340 − 200 − 1 = 139.
    expect(tooltip.style.left).toBe('99px');
    expect(tooltip.style.top).toBe('139px');
    expect(tooltip.style.getPropertyValue('--stem-left')).toBe('50px');
    expect(tooltip.classList).toContain('below');
  });

  it('sits before the anchor on its line when asked, centred on its height, its stem pointing at it', async () => {
    anchor.set({ centre: 200, top: 300 });
    await render('start');

    // Its right edge on the anchor's left, 180: 180 − 100 − 50 − 1 = 29; its middle on the
    // anchor's, 320: 320 − 15 − 200 − 1 = 104.
    expect(tooltip.style.left).toBe('29px');
    expect(tooltip.style.top).toBe('104px');
    expect(tooltip.classList).toContain('start');
    expect(tooltip.classList).not.toContain('below');
  });

  it('is drawn above unless asked otherwise', async () => {
    anchor.set({ centre: 200, top: 300 });
    await render(null);

    expect(tooltip.style.top).toBe('69px');
    expect(tooltip.classList).not.toContain('below');
    expect(tooltip.classList).not.toContain('start');
  });

  it('stays inside the container near its left edge, the stem still on the anchor', async () => {
    anchor.set({ centre: 71, top: 300 });
    await render();

    expect(tooltip.style.left).toBe('0px');
    expect(tooltip.style.getPropertyValue('--stem-left')).toBe('20px');
  });

  it('stays inside the container near its right edge', async () => {
    anchor.set({ centre: 340, top: 300 });
    await render();

    expect(tooltip.style.left).toBe('200px');
    expect(tooltip.style.getPropertyValue('--stem-left')).toBe('89px');
  });

  describe('when its container scrolls, or it, what holds the anchor or its text changes size', () => {
    // The browser's watch on sizes, which jsdom lacks: `resize` tells the watchers of an element
    // that its size changed.
    const observed = new Set<Element>();
    let resize: (target: Element) => void = () => undefined;

    beforeEach(() => {
      observed.clear();
      window.ResizeObserver = class implements ResizeObserver {
        constructor(callback: ResizeObserverCallback) {
          resize = (target) => {
            if (observed.has(target)) callback([], this);
          };
        }
        observe(target: Element): void {
          observed.add(target);
        }
        unobserve(target: Element): void {
          observed.delete(target);
        }
        disconnect(): void {
          observed.clear();
        }
      };
    });

    afterEach(() => {
      Reflect.deleteProperty(window, 'ResizeObserver');
    });

    it('places itself again on the anchor, which the change moved', async () => {
      anchor.set({ centre: 200, top: 300 });
      await render();
      const root = fixture.nativeElement as HTMLElement;
      const container = root.querySelector<HTMLElement>('.container')!;
      const day = root.querySelector<HTMLElement>('button')!;
      // The container narrowed, and the anchor at its end came 60 px nearer its start: nothing
      // but the size's change says so.
      day.getBoundingClientRect = () =>
        ({ left: 120, width: 40, top: 300, bottom: 340, height: 40 }) as DOMRect;

      resize(container);
      await fixture.whenStable();

      // The anchor's centre, 140, inside the border: 140 − 50 − 1 = 89; the tip's left 89 − 50.
      expect(tooltip.style.left).toBe('39px');
      expect(tooltip.style.getPropertyValue('--stem-left')).toBe('50px');
    });

    it('places itself again when what holds the anchor changes size, the container unchanged', async () => {
      anchor.set({ centre: 200, top: 300 });
      await render('above', true);
      const root = fixture.nativeElement as HTMLElement;
      const group = root.querySelector<HTMLElement>('.group')!;
      const day = root.querySelector<HTMLElement>('button')!;
      // The name beside the anchor widened (its typeface arrived late), and the anchor came 60 px
      // nearer the container's start.
      day.getBoundingClientRect = () =>
        ({ left: 120, width: 40, top: 300, bottom: 340, height: 40 }) as DOMRect;

      resize(group);
      await fixture.whenStable();

      expect(tooltip.style.left).toBe('39px');
    });

    it('places itself again when its own text widens, its container and the anchor unchanged', async () => {
      anchor.set({ centre: 200, top: 300 });
      await render('start');
      // Its typeface arrived late and widened it by 20 px.
      Object.defineProperty(tooltip, 'offsetWidth', { value: TIP.width + 20 });

      resize(tooltip);
      await fixture.whenStable();

      // Its right edge still on the anchor's left: 180 − 120 − 50 − 1 = 9.
      expect(tooltip.style.left).toBe('9px');
    });

    // The container scrolled 120 px down and 40 px right: the anchor, drawn that much higher and
    // further left, is where it was among what the container holds. It answers the container.
    function scrolled(anchorCentre: number): HTMLElement {
      const root = fixture.nativeElement as HTMLElement;
      const container = root.querySelector<HTMLElement>('.container')!;
      Object.defineProperty(container, 'scrollTop', { value: 120 });
      Object.defineProperty(container, 'scrollLeft', { value: 40 });
      root.querySelector<HTMLElement>('button')!.getBoundingClientRect = () =>
        ({
          left: anchorCentre - 20,
          width: 40,
          top: 180,
          bottom: 220,
          height: 40,
        }) as DOMRect;
      return container;
    }

    describe('in a container that scrolls', () => {
      it('places itself again on the anchor among what the container holds', async () => {
        anchor.set({ centre: 200, top: 300 });
        await render();

        resize(scrolled(160));
        await fixture.whenStable();

        // As before the scroll: the anchor's centre 160 − 50 − 1 + 40 = 149, its top
        // 180 − 200 − 1 + 120 = 99.
        expect(tooltip.style.left).toBe('99px');
        expect(tooltip.style.top).toBe('69px');
        expect(tooltip.style.getPropertyValue('--stem-left')).toBe('50px');
      });

      it('stays inside the part of the container shown as it scrolls, near its left edge', async () => {
        anchor.set({ centre: 200, top: 300 });
        await render();

        scrolled(71).dispatchEvent(new Event('scroll'));
        await fixture.whenStable();

        // The part shown starts 40 px into what the container holds; the anchor's centre is at 60.
        expect(tooltip.style.left).toBe('40px');
        expect(tooltip.style.getPropertyValue('--stem-left')).toBe('20px');
      });

      it('stays inside the part of the container shown as it scrolls, near its right edge', async () => {
        anchor.set({ centre: 200, top: 300 });
        await render();

        scrolled(340).dispatchEvent(new Event('scroll'));
        await fixture.whenStable();

        // The part shown ends at 40 + 300 = 340; the anchor's centre is at 329.
        expect(tooltip.style.left).toBe('240px');
        expect(tooltip.style.getPropertyValue('--stem-left')).toBe('89px');
      });
    });

    it('follows a new anchor when what holds the new one changes size, the tip still shown', async () => {
      const switching = TestBed.createComponent(SwitchHost);
      fixture = switching;
      const root = switching.nativeElement as HTMLElement;
      const container = root.querySelector<HTMLElement>('.container')!;
      const [, secondGroup] = root.querySelectorAll<HTMLElement>('.group');
      const [first, second] = root.querySelectorAll<HTMLElement>('button');
      tooltip = root.querySelector<HTMLElement>('app-tooltip')!;
      container.getBoundingClientRect = () =>
        ({ left: CONTAINER.left, top: CONTAINER.top }) as DOMRect;
      Object.defineProperty(container, 'clientWidth', { value: CONTAINER.width });
      Object.defineProperty(container, 'clientLeft', { value: CONTAINER.border });
      Object.defineProperty(container, 'clientTop', { value: CONTAINER.border });
      Object.defineProperty(tooltip, 'offsetWidth', { value: TIP.width });
      Object.defineProperty(tooltip, 'offsetHeight', { value: TIP.height });
      const at = (centre: number) => () =>
        ({ left: centre - 20, width: 40, top: 300, bottom: 340, height: 40 }) as DOMRect;
      first!.getBoundingClientRect = at(120);
      second!.getBoundingClientRect = at(200);
      await switching.whenStable();

      // The mouse moved on to the second day: the same tip points at it.
      switching.componentInstance.onSecond.set(true);
      await switching.whenStable();
      // Then the name beside it widened and moved it 60 px nearer the container's start.
      second!.getBoundingClientRect = at(140);
      resize(secondGroup!);
      await switching.whenStable();

      // The second day's centre, 140, inside the border: 89; the tip's left 89 − 50.
      expect(tooltip.style.left).toBe('39px');
    });

    it('watches nothing once it is gone, nor its container’s scroll', async () => {
      anchor.set({ centre: 200, top: 300 });
      await render('above', true);
      expect(observed.size).toBeGreaterThan(0);
      const container = scrolled(71);

      fixture.destroy();
      container.dispatchEvent(new Event('scroll'));

      expect(observed.size).toBe(0);
      expect(tooltip.style.left).toBe('99px');
    });
  });
});
