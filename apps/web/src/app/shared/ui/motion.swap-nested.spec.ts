import { Component, input, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion, Swap, SwapFoot } from './motion';

@Component({
  selector: 'app-inner',
  hostDirectives: [Swap],
  host: { '[attr.data-height]': 'height()', '[attr.data-top]': 'top()' },
  template: `<p class="text"><ng-content /></p>`,
})
class Inner {
  readonly height = input.required<number>();
  readonly top = input(0);
}

@Component({
  selector: 'app-outer',
  imports: [Inner, SwapFoot],
  hostDirectives: [Swap],
  host: { '[attr.data-height]': 'height()' },
  template: `@for (column of columns; track column) {
      <div class="column {{ column }}">
        <p class="header"></p>
        @if (open() === column) {
          <app-inner class="hours" [height]="200" [top]="124" style="margin-top: 4px">
            Horas
          </app-inner>
        } @else {
          <app-inner class="boxes" [height]="50">Cajas</app-inner>
        }
      </div>
    }
    <div class="foot" appSwapFoot></div>`,
})
class Outer {
  readonly open = input.required<string | null>();
  readonly height = input.required<number>();
  protected readonly columns = ['a', 'b'];
}

@Component({
  imports: [Outer],
  template: `<div class="card">
    <div class="box"><app-outer [open]="open()" [height]="height()" /></div>
  </div>`,
})
class Host {
  readonly open = signal<string | null>(null);
  readonly height = signal(300);
}

@Component({
  selector: 'app-lines',
  imports: [Swap],
  hostDirectives: [Swap],
  template: `<div class="line">
    @switch (shown()) {
      @case ('hint') {
        <div class="hint" appSwap="cut" data-height="20"><p class="text">Pista</p></div>
      }
      @case ('checking') {
        <div class="checking" appSwap="cut" data-height="20"><p class="text">Comprobando</p></div>
      }
      @default {
        <div class="error" appSwap="cut" data-height="20"><p class="text">Incorrecto</p></div>
      }
    }
  </div>`,
})
class Lines {
  readonly shown = input.required<string>();
}

@Component({
  imports: [Lines],
  template: `<div class="box"><app-lines [shown]="shown()" /></div>`,
})
class LinesHost {
  readonly shown = signal('hint');
}

describe('Swap, of parts inside another part', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(() => {
    // A part that leaves is held on the page by Angular's leave animations, off in tests by
    // default.
    TestBed.configureTestingModule({ animationsEnabled: true });
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
    installHeights();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  async function render({ drawn = true }: { drawn?: boolean } = {}): Promise<
    ComponentFixture<Host>
  > {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    if (drawn) resizes.draw();
    return fixture;
  }

  async function open(
    fixture: ComponentFixture<Host>,
    column: string | null,
    height: number,
  ): Promise<void> {
    fixture.componentInstance.open.set(column);
    fixture.componentInstance.height.set(height);
    await fixture.whenStable();
  }

  function get(fixture: ComponentFixture<Host>, selector: string): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  function parts(fixture: ComponentFixture<Host>, column: string): string[] {
    return Array.from(get(fixture, `.column.${column}`).querySelectorAll('app-inner'), (part) =>
      part.textContent.trim(),
    ).sort();
  }

  function seen(element: HTMLElement): number {
    return element.style.opacity === '' ? 1 : Number(element.style.opacity);
  }

  function carried(element: HTMLElement): number | null {
    const translate = element.style.translate;
    return translate === '' ? null : parseFloat(translate.split(' ')[1] ?? '0');
  }

  /**
   * How far up from its bottom `element` is cut off, in px (a reach past it when negative); null
   * when it is not.
   */
  function cutBelow(element: HTMLElement): number | null {
    const bottom = /^inset\(-100vh -100vw (-?[\d.]+)px -100vw\)$/.exec(element.style.clipPath)?.[1];
    return bottom === undefined ? null : parseFloat(bottom);
  }

  async function advance(fixture: ComponentFixture<Host>, ms: number): Promise<void> {
    clock.advance(ms);
    await fixture.whenStable();
  }

  it('glides the box of the part around, from the height it was last drawn at to its new one, and not the column', async () => {
    const fixture = await render();

    await open(fixture, 'a', 400);
    const box = get(fixture, '.box');
    expect(box.style.height).toBe('300px');
    expect(get(fixture, '.column.a').style.height).toBe('');
    expect(get(fixture, '.column.a').style.clipPath).not.toContain('glide-overhang');

    clock.advance(200);
    expect(parseFloat(box.style.height)).toBeCloseTo(387.5, 1);

    await advance(fixture, 200);
    expect(box.getAttribute('style') ?? '').toBe('');
  });

  it('clips what the box of the part around holds only below its bottom edge', async () => {
    const fixture = await render();

    await open(fixture, 'a', 400);

    expect(get(fixture, '.box').style.clipPath).toBe(
      'inset(-100vh -100vw calc(-1 * var(--glide-overhang, 0px)) -100vw)',
    );
  });

  it('crossfades the column: the part that goes stays where it was, under its header, under the one that comes, and leaves', async () => {
    const fixture = await render();
    get(fixture, '.column.a').dataset['top'] = '100';

    await open(fixture, 'a', 400);
    expect(parts(fixture, 'a')).toEqual(['Cajas', 'Horas']);
    const going = get(fixture, '.column.a .boxes');
    expect(going.style.position).toBe('absolute');
    // Where the part that comes is, as the one that goes was: under the header, at its margin.
    expect([going.style.top, going.style.left, going.style.right]).toEqual(['20px', '0px', '0px']);
    expect(going.style.zIndex).toBe('-1');
    expect(going.inert).toBe(true);
    const column = get(fixture, '.column.a');
    expect([column.style.position, column.style.isolation]).toEqual(['relative', 'isolate']);

    clock.advance(100);
    expect(seen(get(fixture, '.column.a .hours .text'))).toBeCloseTo(0.5, 2);
    expect(seen(get(fixture, '.column.a .boxes .text'))).toBe(1);
    clock.advance(200);
    expect(seen(get(fixture, '.column.a .boxes .text'))).toBeCloseTo(0.5, 2);

    await advance(fixture, 100);
    expect(parts(fixture, 'a')).toEqual(['Horas']);
    expect(column.getAttribute('style') ?? '').toBe('');
  });

  it('carries the foot from where the part around ends after each render while the box glides, before the engine’s next frame', async () => {
    const fixture = await render();
    await open(fixture, 'a', 400);

    // The room on the screen gives the open column fewer hours in the next render, at once.
    fixture.componentInstance.height.set(380);
    await fixture.whenStable();

    expect(get(fixture, '.box').style.height).toBe('300px');
    expect(carried(get(fixture, '.foot'))).toBe(-80);
  });

  it("shows below the box's bottom edge only the foot of the part around while it glides: its columns end at the edge", async () => {
    const fixture = await render();

    await open(fixture, 'a', 400);
    get(fixture, '.column.a').dataset['height'] = '395';

    clock.advance(200);
    // The box is 387.5 px tall.
    expect(cutBelow(get(fixture, '.column.a'))).toBeCloseTo(7.5, 1);
    expect(cutBelow(get(fixture, '.column.b'))).toBeCloseTo(-337.5, 1);
    expect(get(fixture, '.foot').style.clipPath).toBe('');

    await advance(fixture, 200);
    expect(get(fixture, '.column.a').style.clipPath).toBe('');
  });

  it("carries the foot of the part around with the box's bottom edge while it glides", async () => {
    const fixture = await render();

    await open(fixture, 'a', 400);
    expect(carried(get(fixture, '.foot'))).toBe(-100);

    clock.advance(200);
    expect(carried(get(fixture, '.foot'))).toBeCloseTo(-12.5, 1);

    await advance(fixture, 200);
    expect(carried(get(fixture, '.foot'))).toBeNull();
  });

  it('glides the box once when two columns change at once, from the height it was drawn at', async () => {
    const fixture = await render();
    await open(fixture, 'a', 400);
    await advance(fixture, 400);
    resizes.draw();

    await open(fixture, 'b', 400);
    expect(get(fixture, '.box').style.height).toBe('400px');
    clock.advance(200);
    expect(get(fixture, '.box').style.height).toBe('400px');
    expect(parts(fixture, 'a')).toEqual(['Cajas', 'Horas']);
    expect(parts(fixture, 'b')).toEqual(['Cajas', 'Horas']);

    await advance(fixture, 200);
    expect(parts(fixture, 'a')).toEqual(['Cajas']);
    expect(parts(fixture, 'b')).toEqual(['Horas']);
  });

  it('glides on from where the box is when a column changes again, the part that went from it leaving at once', async () => {
    const fixture = await render();
    await open(fixture, 'a', 400);
    clock.advance(200);

    await open(fixture, null, 300);

    expect(parseFloat(get(fixture, '.box').style.height)).toBeCloseTo(387.5, 1);
    // The column's boxes that first went are gone; its hours go now, under its boxes back.
    expect(parts(fixture, 'a')).toEqual(['Cajas', 'Horas']);
    expect(get(fixture, '.column.a .hours').style.position).toBe('absolute');
    clock.advance(200);
    expect(parseFloat(get(fixture, '.box').style.height)).toBeCloseTo(310.9, 1);
  });

  it('glides the box of the part around from where its margin ended to where it ends', async () => {
    const fixture = await render();
    get(fixture, 'app-outer').style.marginBottom = '10px';

    await open(fixture, 'a', 400);
    const box = get(fixture, '.box');
    expect(box.style.height).toBe('310px');

    clock.advance(200);
    expect(parseFloat(box.style.height)).toBeCloseTo(397.5, 1);
  });

  it('glides from the height of the part around as it is, when it was never drawn', async () => {
    const fixture = await render({ drawn: false });

    await open(fixture, 'a', 400);

    expect(get(fixture, '.box').style.height).toBe('400px');
  });

  describe('how much taller what holds the box will be once it is still', () => {
    it('is what the box has left to glide to the part around', async () => {
      const fixture = await render();

      await open(fixture, 'a', 400);
      clock.advance(200);

      expect(TestBed.inject(Motion).growth(get(fixture, '.card'))).toBeCloseTo(12.5, 1);
    });
  });
  it('glides a box that holds nothing but its parts itself, not the box of the part around: what is under it in that part follows it', async () => {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = TestBed.createComponent(LinesHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector('.hint')?.setAttribute('data-height', '40');
    resizes.draw();

    fixture.componentInstance.shown.set('checking');
    await fixture.whenStable();
    const line = root.querySelector<HTMLElement>('.line');
    expect(line?.style.height).toBe('40px');
    expect(line?.style.clipPath).toBe(
      'inset(-100vh -100vw calc(-1 * var(--glide-overhang, 0px)) -100vw)',
    );
    expect(root.querySelector<HTMLElement>('.box')?.getAttribute('style') ?? '').toBe('');

    clock.advance(200);
    expect(parseFloat(line?.style.height ?? '')).toBeCloseTo(22.5, 1);
    expect(root.querySelector<HTMLElement>('.box')?.getAttribute('style') ?? '').toBe('');
  });

  it('changes a part marked `cut` by cut while its box glides, the box gliding on from where it is to the part that comes', async () => {
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = TestBed.createComponent(LinesHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector('.hint')?.setAttribute('data-height', '40');
    fixture.componentInstance.shown.set('checking');
    await fixture.whenStable();
    clock.advance(100);
    const line = root.querySelector<HTMLElement>('.line');
    const checking = root.querySelector('.checking');

    fixture.componentInstance.shown.set('error');
    await fixture.whenStable();
    // Off the page, as a browser lays it out.
    checking?.setAttribute('data-height', '0');

    expect(checking?.isConnected).toBe(false);
    expect((checking as HTMLElement | null)?.style.display).toBe('none');
    expect(root.querySelector<HTMLElement>('.error .text')?.style.opacity).toBe('');
    expect(parseFloat(line?.style.height ?? '')).toBeCloseTo(28.44, 1);
    clock.advance(200);
    expect(parseFloat(line?.style.height ?? '')).toBeCloseTo(21.05, 1);
  });

  it('ends a crossfade still running in its box as a part marked `cut` changes by cut', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(LinesHost);
    await fixture.whenStable();
    const hint = (fixture.nativeElement as HTMLElement).querySelector('.hint');
    // Taller than the check, the hint crossfades with it.
    hint?.setAttribute('data-height', '30');
    fixture.componentInstance.shown.set('checking');
    await fixture.whenStable();
    expect(hint?.isConnected).toBe(true);
    clock.advance(100);

    fixture.componentInstance.shown.set('error');
    await fixture.whenStable();

    expect(hint?.isConnected).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.checking')).toBeNull();
  });
});
