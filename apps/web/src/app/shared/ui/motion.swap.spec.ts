import { Component, input, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion, Swap } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';

/** A part that takes another's place, as the times and their summary do. */
@Component({
  selector: 'app-part',
  hostDirectives: [Swap],
  host: { '[attr.data-height]': 'height()' },
  template: '<ng-content />',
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
          <app-part class="second" [height]="secondHeight()">Segunda</app-part>
        } @else {
          <app-part class="first" [height]="300">Primera</app-part>
        }
      </div>
    </div>
  }`,
})
class Host {
  readonly shown = signal(true);
  readonly second = signal(false);
  readonly secondHeight = signal(200);
}

describe('Swap', () => {
  let clock: MotionClock;
  const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');

  beforeEach(() => {
    // A part that leaves is held on the page by Angular's leave animations, off in tests by default.
    TestBed.configureTestingModule({ animationsEnabled: true });
    installTestScreen();
    clock = installMotionClock();
    // jsdom lays nothing out: an element is as tall as written on it, or as its part says.
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.style.height === ''
          ? Number(this.dataset['height'] ?? 0)
          : parseFloat(this.style.height);
      },
    });
  });

  afterEach(() => {
    clock.uninstall();
    if (offsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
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

  function find(fixture: ComponentFixture<Host>, selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(selector);
  }

  function get(fixture: ComponentFixture<Host>, selector: string): HTMLElement {
    const found = find(fixture, selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  /** The parts in the box, in no order: the one that goes stays out of the flow. */
  function parts(fixture: ComponentFixture<Host>): string[] {
    return Array.from(get(fixture, '.box').children, (part) => part.textContent.trim()).sort();
  }

  /** Moves the motion on, and lets the page take away what has left. */
  async function advance(fixture: ComponentFixture<Host>, ms: number): Promise<void> {
    clock.advance(ms);
    await fixture.whenStable();
  }

  it('shows the part the page first draws, with nothing written on it or on its box', async () => {
    const fixture = await render();

    expect(parts(fixture)).toEqual(['Primera']);
    expect(get(fixture, '.first').getAttribute('style')).toBeNull();
    expect(get(fixture, '.box').getAttribute('style')).toBeNull();
  });

  it('keeps the part that goes where it was, over the one that comes, out of reach', async () => {
    const fixture = await render();

    await swap(fixture);

    expect(parts(fixture)).toEqual(['Primera', 'Segunda']);
    const going = get(fixture, '.first');
    expect(going.style.position).toBe('absolute');
    expect([going.style.top, going.style.left, going.style.right]).toEqual(['0px', '0px', '0px']);
    expect(going.inert).toBe(true);
    expect(going.getAttribute('aria-hidden')).toBe('true');
  });

  it('crossfades the parts in 0.2 s: the one that goes fades out and leaves', async () => {
    const fixture = await render();
    await swap(fixture);

    clock.advance(100);
    expect(Number(get(fixture, '.first').style.opacity)).toBeCloseTo(0.5, 2);
    expect(Number(get(fixture, '.second').style.opacity)).toBeCloseTo(0.5, 2);

    await advance(fixture, 100);
    expect(parts(fixture)).toEqual(['Segunda']);
    expect(get(fixture, '.second').style.opacity).toBe('');
  });

  it('fades the part that comes in from unseen, unseen from the change that brings it', async () => {
    const fixture = await render();

    // Before any frame of the motion: the page is never drawn with the part seen.
    fixture.componentInstance.second.set(true);
    fixture.detectChanges();

    expect(get(fixture, '.second').style.opacity).toBe('0');
  });

  it('glides the box from the height of the part that went to that of the part that came', async () => {
    TestBed.inject(Motion).curve.set('smooth');
    const fixture = await render();

    await swap(fixture);
    const box = get(fixture, '.box');
    expect(box.style.height).toBe('300px');
    expect(box.style.position).toBe('relative');
    expect(box.style.overflowY).toBe('clip');

    clock.advance(200);
    expect(parseFloat(box.style.height)).toBeCloseTo(212.5, 1);

    clock.advance(200);
    expect(box.getAttribute('style') ?? '').toBe('');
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
    expect(parts(fixture)).toEqual(['Primera']);
  });

  it('fades out the part that goes from where its fading in had got to', async () => {
    const fixture = await render();
    await swap(fixture);
    clock.advance(100);

    await swap(fixture, false);
    // The first part, still fading out, leaves at once.
    expect(parts(fixture)).toEqual(['Primera', 'Segunda']);
    clock.advance(50);

    // At the same pace as a whole fade: halfway faded in, it is gone in 0.1 s.
    expect(Number(get(fixture, '.second').style.opacity)).toBeCloseTo(0.25, 2);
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
    });
  });

  it('puts the part that comes in place of the other at once before the motion has loaded', async () => {
    const fixture = await render({ loaded: false });

    await swap(fixture);

    expect(parts(fixture)).toEqual(['Segunda']);
    expect(get(fixture, '.box').getAttribute('style')).toBeNull();
  });
});
