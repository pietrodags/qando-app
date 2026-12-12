import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { restoreWindow, setWindow } from '../../../test/window-values';
import { Grow, Motion } from './motion';

const REDUCED = '(prefers-reduced-motion: reduce)';

@Component({
  imports: [Grow],
  template: `<div class="box" [attr.data-top]="top()">
    <div [appGrow]="asking()" [attr.data-height]="asking() ? 56 : 44"></div>
  </div>`,
})
class Host {
  readonly top = signal(560);
  readonly asking = signal(false);
}

describe('Motion.reveal', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;
  let fixture: ComponentFixture<Host>;
  let scrolledTo: number;
  let scrolls: number;

  beforeEach(() => {
    installHeights();
    clock = installMotionClock();
    resizes = installResizeObserver();
    setWindow('innerHeight', 600);
    scrolledTo = 0;
    scrolls = 0;
    setWindow('scrollY', () => scrolledTo);
    vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
      expect(options.behavior).toBe('instant');
      scrolledTo = options.top ?? NaN;
      scrolls += 1;
    }) as typeof window.scrollTo);
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
    restoreWindow();
  });

  async function asked({ top = 560, reduced = false } = {}): Promise<Motion> {
    installTestScreen({ [REDUCED]: reduced });
    const motion = TestBed.inject(Motion);
    await motion.load();
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.top.set(top);
    await fixture.whenStable();
    resizes.draw();
    fixture.componentInstance.asking.set(true);
    await fixture.whenStable();
    return motion;
  }

  function box(): HTMLElement {
    const found = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.box');
    if (found === null) throw new Error('No box on the page');
    return found;
  }

  it('scrolls the page along with the glide, for the element to end 10 px above the bottom of the screen once still', async () => {
    const motion = await asked();

    motion.reveal(box());
    expect(scrolledTo).toBeLessThan(1);

    clock.advance(200);
    expect(scrolledTo).toBeGreaterThan(5);
    expect(scrolledTo).toBeLessThan(26);

    clock.advance(200);
    // 560 + 56 + 10 − 600.
    expect(scrolledTo).toBe(26);
  });

  it('never scrolls the top of the element off the screen', async () => {
    setWindow('innerHeight', 50);
    const motion = await asked({ top: 20 });

    motion.reveal(box());
    clock.advance(400);

    expect(scrolledTo).toBe(20);
  });

  it('leaves the page where it is when the element ends above the bottom of the screen', async () => {
    const motion = await asked({ top: 500 });

    motion.reveal(box());
    clock.advance(400);

    expect(scrolls).toBe(0);
  });

  it('scrolls at once with reduced motion', async () => {
    const motion = await asked({ reduced: true });

    motion.reveal(box());

    expect(scrolledTo).toBe(26);
  });

  it('leaves the page where the person takes it while it scrolls', async () => {
    const motion = await asked();

    motion.reveal(box());
    clock.advance(200);
    window.dispatchEvent(new Event('wheel'));
    const left = scrolledTo;
    clock.advance(200);

    expect(scrolledTo).toBe(left);
  });
});
