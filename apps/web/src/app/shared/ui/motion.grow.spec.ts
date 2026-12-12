import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { restoreWindow, setWindow } from '../../../test/window-values';
import { Grow, type GrowCut, Motion } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';

@Component({
  imports: [Grow],
  template: `<div class="card">
    <div data-side-by-side>
      <div class="box">
        <div class="part" [appGrow]="saved()" [appGrowCut]="cut()" [attr.data-height]="height()">
          <p class="hours"></p>
          @if (saved() > 0) {
            <p class="pills"></p>
          }
          @if (noted()) {
            <p class="note"></p>
          }
        </div>
      </div>
      <div class="other-box">
        <div [appGrow]="otherSaved()" [attr.data-height]="otherHeight()"></div>
      </div>
    </div>
  </div>`,
})
class Host {
  readonly saved = signal(0);
  readonly noted = signal(false);
  readonly cut = signal<GrowCut>('edge');
  readonly height = signal(100);
  readonly otherSaved = signal(0);
  readonly otherHeight = signal(80);
}

describe('Grow', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    installTestScreen();
    installHeights();
    clock = installMotionClock();
    resizes = installResizeObserver();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  async function render({ loaded = true, drawn = true } = {}): Promise<void> {
    if (loaded) await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    if (drawn) resizes.draw();
  }

  async function save(saved: number, height: number): Promise<void> {
    fixture.componentInstance.saved.set(saved);
    fixture.componentInstance.height.set(height);
    await fixture.whenStable();
  }

  function get(selector: string): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  const boxHeight = (): number => parseFloat(get('.box').style.height);

  it('glides the box from the height it was drawn at to the one it has now', async () => {
    await render();

    await save(1, 140);
    expect(boxHeight()).toBe(100);

    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(135, 1);

    clock.advance(200);
    expect(get('.box').getAttribute('style') ?? '').toBe('');
  });

  it('glides the box from where the margin of what it holds ended to where it ends', async () => {
    await render();
    get('.part').style.marginTop = '10px';

    await save(1, 140);
    expect(boxHeight()).toBe(110);

    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(145, 1);
  });

  it('glides it back when what it holds is shorter', async () => {
    await render();

    await save(1, 60);

    expect(boxHeight()).toBe(100);
    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(65, 1);
  });

  it('goes on from where the box is when it changes again as it glides', async () => {
    await render();
    await save(1, 140);
    clock.advance(200);
    resizes.draw();

    await save(0, 100);

    expect(boxHeight()).toBeCloseTo(135, 1);
    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(104.4, 1);
    clock.advance(200);
    expect(get('.box').getAttribute('style') ?? '').toBe('');
  });

  it('glides to the height the part has by then, also when it changes meanwhile for another reason', async () => {
    await render();
    await save(1, 140);

    await save(1, 120);

    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(117.5, 1);
  });

  it('glides by the height the page is laid out at, whatever size it is drawn at', async () => {
    // What a `ResizeObserver` tells is the layout's.
    await render();
    vi.restoreAllMocks();
    installTestScreen();
    installHeights({ scale: 0.5 });
    get('.hours').dataset['height'] = '130';

    await save(1, 140);
    expect(boxHeight()).toBe(100);
    expect(get('.hours').style.clipPath).toBe('inset(-100vh -100vw 30px -100vw)');

    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(135, 1);
  });

  it('ends everything the part holds at the bottom edge of the box while it glides', async () => {
    await render();
    get('.hours').dataset['height'] = '130';

    await save(1, 140);
    expect(get('.hours').style.clipPath).toBe('inset(-100vh -100vw 30px -100vw)');

    clock.advance(400);
    expect(get('.hours').getAttribute('style') ?? '').toBe('');
  });

  it('ends what the part holds the room the box keeps under it below its bottom edge, when told to', async () => {
    await render();
    fixture.componentInstance.cut.set('overhang');
    get('.hours').dataset['height'] = '130';

    await save(1, 140);
    expect(get('.box').style.clipPath).toBe(
      'inset(-100vh -100vw calc(-1 * var(--glide-overhang, 0px)) -100vw)',
    );
    expect(get('.hours').style.clipPath).toBe('');

    clock.advance(200);
    expect(get('.hours').style.clipPath).toBe('');
    clock.advance(200);
    expect(get('.box').getAttribute('style') ?? '').toBe('');
  });

  it('draws what the part holds whole, past the bottom edge of the box, when told to', async () => {
    await render();
    fixture.componentInstance.cut.set('none');
    get('.hours').dataset['height'] = '130';

    await save(1, 140);
    expect(boxHeight()).toBe(100);
    expect(get('.box').style.clipPath).toBe('');
    expect(get('.hours').style.clipPath).toBe('');

    clock.advance(200);
    expect(boxHeight()).toBeGreaterThan(110);
    expect(get('.box').style.clipPath).toBe('');
  });

  it('fades in what comes, over what stays whole', async () => {
    await render();

    await save(1, 140);
    expect(get('.pills').style.opacity).toBe('0');
    expect(get('.hours').style.opacity).toBe('');

    clock.advance(100);
    expect(Number(get('.pills').style.opacity)).toBeCloseTo(0.5, 2);

    clock.advance(100);
    expect(get('.pills').style.opacity).toBe('');
  });

  it('glides to the height that what it holds only takes in a later render', async () => {
    await render();

    await save(1, 100);
    await save(1, 60);

    expect(boxHeight()).toBe(100);
    clock.advance(200);
    expect(boxHeight()).toBeCloseTo(65, 1);
  });

  it('leaves what came before as it is when it changes again', async () => {
    await render();
    await save(1, 140);
    clock.advance(400);

    await save(2, 160);

    expect(get('.pills').style.opacity).toBe('');
  });

  it('leaves as it is what came in a render of its own when what it is given changes later', async () => {
    await render();
    fixture.componentInstance.noted.set(true);
    await fixture.whenStable();

    await save(1, 140);

    expect(get('.note').style.opacity).toBe('');
    expect(get('.pills').style.opacity).toBe('0');
  });

  it('measures every box that glides before it moves any, for the page to be laid out once', async () => {
    await render();
    fixture.componentInstance.otherSaved.set(1);
    fixture.componentInstance.otherHeight.set(20);
    await save(1, 40);
    const boxes = [get('.box'), get('.other-box')];
    const heights = (): string[] => boxes.map(({ style }) => style.height);
    const before = heights();
    const measuredAfterMoving: boolean[] = [];
    const computed = vi.spyOn(window, 'getComputedStyle');
    const measure = computed.getMockImplementation();
    if (measure === undefined) throw new Error('No heights installed');
    computed.mockImplementation((element, pseudo) => {
      measuredAfterMoving.push(heights().some((height, place) => height !== before[place]));
      return measure(element, pseudo);
    });

    clock.advance(200);

    expect(measuredAfterMoving).toContain(false);
    expect(measuredAfterMoving).not.toContain(true);
    expect(boxes.map(({ style }, place) => style.height === before[place])).toEqual([false, false]);
  });

  it('glides to nothing and no further, with a curve that goes past its end', async () => {
    await render();
    TestBed.inject(Motion).curve.set('bouncy');

    await save(1, 0);
    clock.advance(250);

    expect(get('.box').style.height).toBe('0px');
  });

  describe('on a page that a layout cut the scroll of, shorter than it will be drawn', () => {
    let scrolledTo: number;

    beforeEach(() => {
      scrolledTo = 400;
      setWindow('scrollY', () => scrolledTo);
      vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
        expect(options.behavior).toBe('instant');
        scrolledTo = options.top ?? NaN;
      }) as typeof window.scrollTo);
    });

    afterEach(() => {
      restoreWindow();
    });

    it('scrolls back to where the page was seen as the box starts to glide', async () => {
      await render();
      window.dispatchEvent(new Event('scroll'));

      scrolledTo = 360;
      await save(1, 60);

      expect(scrolledTo).toBe(400);
    });

    it('leaves the page where something else took it up to, not to its end', async () => {
      await render();
      window.dispatchEvent(new Event('scroll'));
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        configurable: true,
        value: 100 + window.innerHeight + 2,
      });

      scrolledTo = 100;
      await save(1, 60);

      expect(scrolledTo).toBe(100);
      Reflect.deleteProperty(document.documentElement, 'scrollHeight');
    });

    it('leaves the page where it is when it is further down', async () => {
      await render();
      scrolledTo = 450;

      await save(1, 60);

      expect(scrolledTo).toBe(450);
    });

    it('leaves the page scrolled as it was as it measures what is gliding', async () => {
      await render();
      await save(1, 60);
      const box = get('.box');
      const computed = vi.spyOn(window, 'getComputedStyle');
      const measure = computed.getMockImplementation();
      if (measure === undefined) throw new Error('No heights installed');
      computed.mockImplementation((element, pseudo) => {
        if (parseFloat(box.style.height) !== 100) scrolledTo = 360;
        return measure(element, pseudo);
      });

      expect(TestBed.inject(Motion).growth(get('.card'))).toBe(-20);

      expect(scrolledTo).toBe(400);
    });

    it('follows the page no more once the motion is gone', async () => {
      await render();
      const stopped = vi.spyOn(window, 'removeEventListener');

      TestBed.resetTestingModule();

      expect(stopped).toHaveBeenCalledWith('scroll', expect.any(Function));
    });
  });

  it('shows what the page first draws as it is', async () => {
    await render({ drawn: false });

    expect(get('.box').getAttribute('style')).toBeNull();
    expect(get('.hours').getAttribute('style')).toBeNull();
  });

  it('changes at once before it was ever drawn', async () => {
    await render({ drawn: false });

    await save(1, 140);

    expect(get('.box').getAttribute('style')).toBeNull();
    expect(get('.pills').getAttribute('style')).toBeNull();
  });

  it('changes at once while it is in something hidden, off the screen', async () => {
    await render();
    get('.card').hidden = true;
    resizes.draw();

    await save(1, 140);

    expect(get('.box').getAttribute('style') ?? '').toBe('');
    expect(get('.pills').style.opacity).toBe('');
  });

  it('changes height at once when what it is given does not change', async () => {
    await render();

    fixture.componentInstance.height.set(140);
    await fixture.whenStable();

    expect(get('.box').getAttribute('style')).toBeNull();
  });

  it('changes at once with reduced motion', async () => {
    installTestScreen({ [REDUCED]: true });
    await render();

    await save(1, 140);

    expect(get('.box').getAttribute('style')).toBeNull();
    expect(get('.pills').getAttribute('style')).toBeNull();
  });

  it('changes at once before the motion has loaded', async () => {
    await render({ loaded: false });

    await save(1, 140);

    expect(get('.box').getAttribute('style')).toBeNull();
    expect(get('.pills').getAttribute('style')).toBeNull();
  });

  describe('how much taller what holds several boxes will be once they are still', () => {
    const growth = (): number => TestBed.inject(Motion).growth(get('.card'));

    it('is what the tallest has left to glide', async () => {
      await render();

      await save(1, 140);

      expect(growth()).toBeCloseTo(40, 5);
      expect(boxHeight()).toBe(100);
    });

    it('is nothing for what a shorter one has', async () => {
      await render();

      fixture.componentInstance.otherSaved.set(1);
      fixture.componentInstance.otherHeight.set(95);
      await fixture.whenStable();

      expect(parseFloat(get('.other-box').style.height)).toBe(80);
      expect(growth()).toBe(0);
      expect(parseFloat(get('.other-box').style.height)).toBe(80);
    });
  });
});
