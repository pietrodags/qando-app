import { Component, input, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion, Swap, SwapCut, SwapFoot } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';

@Component({
  selector: 'app-part',
  imports: [SwapCut, SwapFoot],
  hostDirectives: [Swap],
  host: { '[attr.data-height]': 'height()' },
  template: `<p class="question" appSwapCut></p>
    <p class="text"><ng-content /></p>
    <div class="foot" appSwapFoot></div>
    <div class="after-foot"></div>`,
})
class Part {
  readonly height = input.required<number>();
}

@Component({
  imports: [Part],
  template: `@if (shown()) {
    <div class="card">
      <div class="box">
        @if (second()) {
          <app-part class="second" [height]="secondHeight()" [style.margin-bottom.px]="margin()"
            >Segunda</app-part
          >
        } @else {
          <app-part class="first" [height]="300" [style.margin-top.px]="margin()">Primera</app-part>
        }
      </div>
    </div>
  }`,
})
class Host {
  readonly shown = signal(true);
  readonly second = signal(false);
  readonly secondHeight = signal(200);
  readonly margin = signal<number | null>(null);
}

@Component({
  imports: [Swap],
  template: `<div class="box">
    @if (full()) {
      <div appSwap data-height="100"><p>Guardado</p></div>
    } @else {
      <div appSwap></div>
    }
  </div>`,
})
class Emptied {
  readonly full = signal(true);
}

@Component({
  imports: [Swap],
  template: `<div class="box">
    @if (second()) {
      <div class="second" appSwap="brief" data-height="100"><p class="text">Segunda</p></div>
    } @else {
      <div class="first" appSwap="brief" data-height="300"><p class="text">Primera</p></div>
    }
  </div>`,
})
class BriefHost {
  readonly second = signal(false);
}

@Component({
  imports: [Swap],
  template: `<div class="box">
    @if (second()) {
      <div class="second" appSwap="cut" [attr.data-height]="secondHeight()">
        <p class="text">Segunda</p>
      </div>
    } @else {
      <div class="first" appSwap="cut" data-height="40"><p class="text">Primera</p></div>
    }
  </div>`,
})
class CutHost {
  readonly second = signal(false);
  readonly secondHeight = signal(40);
}

describe('Swap', () => {
  let clock: MotionClock;

  beforeEach(() => {
    // A part that leaves is held on the page by Angular's leave animations, off in tests by
    // default.
    TestBed.configureTestingModule({ animationsEnabled: true });
    installTestScreen();
    clock = installMotionClock();
    installHeights();
  });

  afterEach(() => {
    clock.uninstall();
    vi.restoreAllMocks();
  });

  async function render({ loaded = true }: { loaded?: boolean } = {}): Promise<
    ComponentFixture<Host>
  > {
    if (loaded) await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture;
  }

  async function swap(fixture: ComponentFixture<Host>, second = true): Promise<void> {
    fixture.componentInstance.second.set(second);
    await fixture.whenStable();
  }

  function find(fixture: ComponentFixture<unknown>, selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(selector);
  }

  function get(fixture: ComponentFixture<unknown>, selector: string): HTMLElement {
    const found = find(fixture, selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  function parts(fixture: ComponentFixture<Host>): string[] {
    return Array.from(get(fixture, '.box').children, (part) => part.textContent.trim()).sort();
  }

  function whole(element: HTMLElement): string[] {
    return [element.style.visibility, element.style.opacity];
  }

  function seen(element: HTMLElement): number {
    return element.style.opacity === '' ? 1 : Number(element.style.opacity);
  }

  function carried(element: HTMLElement): number | null {
    const translate = element.style.translate;
    return translate === '' ? null : parseFloat(translate.split(' ')[1] ?? '0');
  }

  function cutBelow(element: HTMLElement): number | null {
    const bottom = /^inset\(-100vh -100vw (-?[\d.]+)px -100vw\)$/.exec(element.style.clipPath)?.[1];
    return bottom === undefined ? null : parseFloat(bottom);
  }

  async function advance(fixture: ComponentFixture<unknown>, ms: number): Promise<void> {
    clock.advance(ms);
    await fixture.whenStable();
  }

  it('shows the part the page first draws, with nothing written on it or on its box', async () => {
    const fixture = await render();

    expect(parts(fixture)).toEqual(['Primera']);
    expect(get(fixture, '.first').getAttribute('style')).toBeNull();
    expect(get(fixture, '.box').getAttribute('style')).toBeNull();
  });

  it('keeps the part that goes where it was, under the one that comes, out of reach', async () => {
    const fixture = await render();

    await swap(fixture);

    expect(parts(fixture)).toEqual(['Primera', 'Segunda']);
    const going = get(fixture, '.first');
    expect(going.style.position).toBe('absolute');
    expect([going.style.top, going.style.left, going.style.right]).toEqual(['0px', '0px', '0px']);
    expect(going.style.zIndex).toBe('-1');
    expect(get(fixture, '.box').style.isolation).toBe('isolate');
    expect(going.inert).toBe(true);
    expect(going.getAttribute('aria-hidden')).toBe('true');
  });

  it('fades the part that comes in over the one that goes in 0.2 s, then the one that goes out under it in 0.2 s, and it leaves', async () => {
    const fixture = await render();
    await swap(fixture);
    const going = get(fixture, '.first .text');
    const coming = get(fixture, '.second .text');

    clock.advance(100);
    expect(seen(coming)).toBeCloseTo(0.5, 2);
    expect(seen(get(fixture, '.second .foot'))).toBeCloseTo(0.5, 2);
    expect(seen(going)).toBe(1);

    clock.advance(100);
    expect(coming.style.opacity).toBe('');
    expect(seen(going)).toBe(1);

    clock.advance(100);
    expect(seen(going)).toBeCloseTo(0.5, 2);
    expect(seen(get(fixture, '.first .foot'))).toBeCloseTo(0.5, 2);

    await advance(fixture, 100);
    expect(parts(fixture)).toEqual(['Segunda']);
  });

  it('fades brief parts into each other at once, in 0.1 s, and the one that goes leaves then', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(BriefHost);
    await fixture.whenStable();
    fixture.componentInstance.second.set(true);
    await fixture.whenStable();
    const going = get(fixture, '.first .text');
    const coming = get(fixture, '.second .text');

    clock.advance(50);
    expect(seen(coming)).toBeCloseTo(0.5, 2);
    expect(seen(going)).toBeCloseTo(0.5, 2);

    await advance(fixture, 51);
    expect(coming.style.opacity).toBe('');
    expect(going.isConnected).toBe(false);
  });

  it("lets a part marked `cut` take the other's place at once where the box keeps its height", async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(CutHost);
    await fixture.whenStable();
    const going = get(fixture, '.first');

    fixture.componentInstance.second.set(true);
    await fixture.whenStable();

    expect(going.isConnected).toBe(false);
    expect(get(fixture, '.second .text').style.opacity).toBe('');
    expect(get(fixture, '.box').style.height).toBe('');
  });

  it('crossfades parts marked `cut` as the box glides where its height changes', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(CutHost);
    fixture.componentInstance.secondHeight.set(70);
    await fixture.whenStable();
    const going = get(fixture, '.first');

    fixture.componentInstance.second.set(true);
    await fixture.whenStable();

    expect(going.isConnected).toBe(true);
    expect(get(fixture, '.second .text').style.opacity).toBe('0');
    expect(get(fixture, '.box').style.height).toBe('40px');
  });

  it('lets parts marked `cut` of one height take each other’s place at once while the box glides, the box gliding on', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(CutHost);
    fixture.componentInstance.secondHeight.set(70);
    await fixture.whenStable();
    fixture.componentInstance.second.set(true);
    await fixture.whenStable();
    clock.advance(100);
    fixture.componentInstance.secondHeight.set(40);
    await fixture.whenStable();
    const going = get(fixture, '.second');

    fixture.componentInstance.second.set(false);
    await fixture.whenStable();

    expect(going.isConnected).toBe(false);
    expect(get(fixture, '.first .text').style.opacity).toBe('');
    expect(get(fixture, '.box').style.height).toBe('40px');
  });

  it('lets a brief part go at once when it goes before it was seen at all', async () => {
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(BriefHost);
    await fixture.whenStable();
    fixture.componentInstance.second.set(true);
    await fixture.whenStable();

    fixture.componentInstance.second.set(false);
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('.second')).toBeNull();
    await advance(fixture, 151);
    expect(get(fixture, '.first .text').style.opacity).toBe('');
    expect(get(fixture, '.box').style.isolation).toBe('');
  });

  it('fades the part that comes in from unseen, unseen from the change that brings it', async () => {
    const fixture = await render();

    fixture.componentInstance.second.set(true);
    fixture.detectChanges();

    expect(get(fixture, '.second .text').style.opacity).toBe('0');
    expect(get(fixture, '.second .foot').style.opacity).toBe('0');
  });

  it('changes what the parts mark to change by cut at once: whole in the part that comes, gone from the one that goes', async () => {
    const fixture = await render();

    await swap(fixture);

    expect(whole(get(fixture, '.second .question'))).toEqual(['', '']);
    expect(get(fixture, '.first .question').style.visibility).toBe('hidden');
    // What holds them is not faded: the question is whole from the start.
    expect(get(fixture, '.second').style.opacity).toBe('');
    clock.advance(100);
    expect(whole(get(fixture, '.second .question'))).toEqual(['', '']);
    expect(get(fixture, '.first').style.opacity).toBe('');
  });

  it('glides the box from the height of the part that went to that of the part that came', async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();

    await swap(fixture);
    const box = get(fixture, '.box');
    expect(box.style.height).toBe('300px');
    expect(box.style.position).toBe('relative');

    clock.advance(200);
    expect(parseFloat(box.style.height)).toBeCloseTo(212.5, 1);

    clock.advance(200);
    expect(box.getAttribute('style') ?? '').toBe('');
  });

  it('glides the box from where the margin of the part that went ended to where that of the part that came ends', async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();
    fixture.componentInstance.margin.set(20);
    await fixture.whenStable();

    await swap(fixture);
    const box = get(fixture, '.box');
    expect(box.style.height).toBe('320px');
    expect(carried(get(fixture, '.first .foot'))).toBe(0);
    expect(carried(get(fixture, '.second .foot'))).toBe(100);

    clock.advance(200);
    expect(parseFloat(box.style.height)).toBeCloseTo(232.5, 1);
  });

  it('clips what the box holds only below its bottom edge and the room its card leaves under it', async () => {
    const fixture = await render();

    await swap(fixture);

    expect(get(fixture, '.box').style.clipPath).toBe(
      'inset(-100vh -100vw calc(-1 * var(--glide-overhang, 0px)) -100vw)',
    );
  });

  it("carries each part's foot, and what follows it, with the box's bottom edge while it glides", async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();

    await swap(fixture);
    expect(carried(get(fixture, '.second .foot'))).toBe(100);
    expect(carried(get(fixture, '.second .after-foot'))).toBe(100);
    expect(carried(get(fixture, '.first .foot'))).toBe(0);

    clock.advance(200);
    expect(carried(get(fixture, '.second .foot'))).toBeCloseTo(12.5, 1);
    expect(carried(get(fixture, '.second .after-foot'))).toBeCloseTo(12.5, 1);
    expect(carried(get(fixture, '.first .foot'))).toBeCloseTo(-87.5, 1);

    await advance(fixture, 200);
    expect(carried(get(fixture, '.second .foot'))).toBeNull();
    expect(carried(get(fixture, '.second .after-foot'))).toBeNull();
  });

  it("shows below the box's bottom edge only each part's foot while it glides: the rest of them ends at the edge", async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();

    await swap(fixture);
    get(fixture, '.second .text').dataset['height'] = '280';
    get(fixture, '.first .text').dataset['height'] = '250';
    expect(cutBelow(get(fixture, '.second .question'))).toBe(-300);

    clock.advance(200);
    // The box is 212.5 px tall.
    expect(cutBelow(get(fixture, '.second .text'))).toBeCloseTo(67.5, 1);
    expect(cutBelow(get(fixture, '.first .text'))).toBeCloseTo(37.5, 1);
    for (const foot of ['.second .foot', '.second .after-foot', '.first .foot']) {
      expect(get(fixture, foot).style.clipPath, foot).toBe('');
    }

    await advance(fixture, 200);
    expect(get(fixture, '.second .text').style.clipPath).toBe('');
    expect(get(fixture, '.second .question').style.clipPath).toBe('');
  });

  it('follows the part that came as it grows or shrinks while the box glides', async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();
    await swap(fixture);
    clock.advance(100);

    fixture.componentInstance.secondHeight.set(100);
    await fixture.whenStable();
    clock.advance(100);

    expect(parseFloat(get(fixture, '.box').style.height)).toBeCloseTo(125, 1);
  });

  it('glides with the curve chosen', async () => {
    TestBed.inject(Motion).curve.set('bouncy');
    const fixture = await render();
    await swap(fixture);

    clock.advance(200);

    expect(parseFloat(get(fixture, '.box').style.height)).toBeCloseTo(195.125, 1);
    expect(carried(get(fixture, '.second .foot'))).toBeCloseTo(-4.875, 1);
  });

  it('glides from where the box is when the parts change again, the part that went leaving at once', async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();
    await swap(fixture);
    clock.advance(200);

    await swap(fixture, false);

    expect(parts(fixture)).toEqual(['Primera', 'Segunda']);
    const box = get(fixture, '.box');
    expect(parseFloat(box.style.height)).toBeCloseTo(212.5, 1);
    expect(get(fixture, '.second').style.position).toBe('absolute');

    await advance(fixture, 200);
    expect(parseFloat(box.style.height)).toBeCloseTo(212.5 + (300 - 212.5) * 0.875, 1);
    expect(carried(get(fixture, '.second .foot'))).toBeCloseTo(212.5 + 87.5 * 0.875 - 200, 1);

    await advance(fixture, 200);
    expect(parts(fixture)).toEqual(['Primera']);
  });

  it('fades out the part that goes from where its fading in had got to', async () => {
    const fixture = await render();
    await swap(fixture);
    clock.advance(100);

    await swap(fixture, false);
    // The first part, still under the second, leaves at once.
    expect(parts(fixture)).toEqual(['Primera', 'Segunda']);
    // As far as it had faded in while the first fades in over it.
    clock.advance(200);
    expect(seen(get(fixture, '.second .text'))).toBeCloseTo(0.5, 2);
    clock.advance(50);

    // At the same pace as a whole fade: halfway faded in, it is gone in 0.1 s.
    expect(seen(get(fixture, '.second .text'))).toBeCloseTo(0.25, 2);
    await advance(fixture, 50);
    expect(parts(fixture)).toEqual(['Primera']);
  });

  it('takes a part away at once when none comes in its place', async () => {
    const fixture = await render();

    fixture.componentInstance.shown.set(false);
    await fixture.whenStable();

    expect(find(fixture, 'app-part')).toBeNull();
  });

  describe('how much taller a card will be once still (growth)', () => {
    it('is what the box has left to glide, for the card the box is in', async () => {
      TestBed.inject(Motion).curve.set('smooth');
      const fixture = await render();
      await swap(fixture);
      clock.advance(200);

      const motion = TestBed.inject(Motion);
      expect(motion.growth(get(fixture, '.card'))).toBeCloseTo(-12.5, 1);
      expect(motion.growth(get(fixture, '.box'))).toBeCloseTo(-12.5, 1);
    });

    it('is nothing for what the box is not in, and once the box is still', async () => {
      const fixture = await render();
      await swap(fixture);
      const motion = TestBed.inject(Motion);

      expect(motion.growth(get(fixture, '.second'))).toBe(0);

      clock.advance(400);
      expect(motion.growth(get(fixture, '.card'))).toBe(0);
    });
  });

  it('folds the part that goes under one with nothing in it, seen until its bottom edge is there', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.inject(Motion).curve.set('smooth');
    await TestBed.inject(Motion).load();
    const fixture = TestBed.createComponent(Emptied);
    await fixture.whenStable();

    fixture.componentInstance.full.set(false);
    await fixture.whenStable();

    const box = get(fixture, '.box');
    expect(box.style.height).toBe('100px');
    expect(box.textContent.trim()).toBe('Guardado');
    clock.advance(200);
    expect(parseFloat(box.style.height)).toBeCloseTo(12.5, 1);

    clock.advance(200);
    await vi.waitFor(() => {
      expect(box.textContent.trim()).toBe('');
    });
    expect(box.getAttribute('style') ?? '').toBe('');

    fixture.componentInstance.full.set(true);
    await fixture.whenStable();
    expect(box.style.height).toBe('0px');
    clock.advance(400);
    await vi.waitFor(() => {
      expect(box.children).toHaveLength(1);
    });
    expect(box.getAttribute('style') ?? '').toBe('');
    expect(warned).not.toHaveBeenCalled();
  });

  describe('in something hidden', () => {
    let resizes: TestResizeObserver;

    beforeEach(() => {
      resizes = installResizeObserver();
    });

    afterEach(() => {
      resizes.uninstall();
    });

    async function hidden(fixture: ComponentFixture<Host>, hide: boolean): Promise<void> {
      get(fixture, '.card').hidden = hide;
      resizes.draw();
      await fixture.whenStable();
    }

    it('puts the part that comes in place of the other at once, off the screen', async () => {
      const fixture = await render();
      await hidden(fixture, true);

      await swap(fixture);

      expect(parts(fixture)).toEqual(['Segunda']);
      expect(get(fixture, '.box').getAttribute('style')).toBeNull();
      expect(get(fixture, '.second').getAttribute('style')).toBeNull();
    });

    it('fades and glides again once it is shown', async () => {
      const fixture = await render();
      await hidden(fixture, true);
      await hidden(fixture, false);

      await swap(fixture);

      expect(parts(fixture)).toEqual(['Primera', 'Segunda']);
      expect(get(fixture, '.box').style.height).toBe('300px');
    });
  });

  describe('with reduced motion', () => {
    beforeEach(() => {
      installTestScreen({ [REDUCED]: true });
    });

    it('puts the part that comes in place of the other at once', async () => {
      const fixture = await render();

      await swap(fixture);

      expect(parts(fixture)).toEqual(['Segunda']);
      expect(get(fixture, '.box').getAttribute('style')).toBeNull();
      expect(get(fixture, '.second').getAttribute('style')).toBeNull();
      expect(get(fixture, '.second .foot').getAttribute('style')).toBeNull();
      expect(get(fixture, '.second .text').getAttribute('style')).toBeNull();
    });
  });

  it('puts the part that comes in place of the other at once before the motion has loaded', async () => {
    const fixture = await render({ loaded: false });

    await swap(fixture);

    expect(parts(fixture)).toEqual(['Segunda']);
    expect(get(fixture, '.box').getAttribute('style')).toBeNull();
  });
});
