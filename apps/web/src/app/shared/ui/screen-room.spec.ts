import {
  Component,
  ElementRef,
  ErrorHandler,
  afterNextRender,
  inject,
  signal,
} from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { installResizeObserver as installDrawingObserver } from '../../../test/resize-observer';
import { TestTransition } from '../../../test/scrolling-page';
import { restoreWindow, setWindow } from '../../../test/window-values';
import { Grow, Motion, Swap } from './motion';
import { screenRoom } from './screen-room';
import { Step, StepStack } from './step-stack';

@Component({
  template: `
    @if (boxes()) {
      <div class="box"></div>
      <div class="box long"></div>
    }
    @if (end()) {
      <div class="end"></div>
    }
  `,
})
class Host {
  readonly active = signal(true);
  readonly boxes = signal(true);
  readonly end = signal(true);
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.end' },
    () => this.active(),
  );
}

@Component({ template: `<div class="box long"></div>` })
class HostInCard {
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.card' },
    () => true,
  );
}

@Component({
  selector: 'app-coming',
  hostDirectives: [Swap],
  host: { 'data-height': '300' },
  template: `<div class="box long"></div>`,
})
class ComingStep {
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.card' },
    () => true,
  );
}

@Component({
  imports: [ComingStep, Swap],
  template: `<div class="card">
    <div class="content">
      @if (coming()) {
        <app-coming />
      } @else {
        <div appSwap data-height="100"></div>
      }
    </div>
  </div>`,
})
class Swapping {
  readonly coming = signal(false);
}

@Component({
  template: `
    <div class="box long"></div>
    <div class="aside" data-height="40"></div>
    <div class="aside" data-height="25"></div>
    <div class="end"></div>
  `,
})
class HostWithAside {
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.end', aside: '.aside' },
    () => true,
  );
}

@Component({
  imports: [Grow],
  template: `
    <div class="box long"></div>
    <div class="aside">
      <div><span [appGrow]="asking()" [attr.data-height]="asking() ? 60 : 44"></span></div>
    </div>
    <div class="end"></div>
  `,
})
class HostWithGrowingAside {
  readonly asking = signal(false);
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.end', aside: '.aside' },
    () => true,
  );
}

@Component({
  imports: [Grow],
  template: `
    <div class="window">
      <div [appGrow]="page()" [attr.data-height]="page() === 1 ? 60 : 100">
        <div class="box long"></div>
      </div>
    </div>
    <div class="end"></div>
  `,
})
class HostWithGlidingBoxes {
  readonly page = signal(1);
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.end' },
    () => true,
  );
}

@Component({
  selector: 'app-boxes',
  template: `<div class="box long"></div>
    <div class="end"></div>`,
})
class StackedBoxes {
  readonly room = screenRoom(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { boxes: '.box', end: '.end' },
    () => true,
  );
}

@Component({
  imports: [Step, StepStack, StackedBoxes],
  template: `
    <app-step-stack [current]="2">
      <ng-template appStep="paso 1"><p>Your name</p></ng-template>
      <ng-template appStep="paso 2"><app-boxes /></ng-template>
    </app-step-stack>
  `,
})
class Stack {}

describe('screenRoom', () => {
  const BELOW = 100;
  let stepTop: number;
  let boxesDown: number;
  let scrolled: number;
  let innerHeight: number;
  let heightReads: number;
  /** How far under the boxes what ends the step ends. */
  let endBelow: () => number;

  beforeEach(() => {
    endBelow = () => BELOW;
    stepTop = 0;
    boxesDown = 400;
    scrolled = 0;
    innerHeight = 600;
    heightReads = 0;
    setWindow('innerHeight', () => {
      heightReads += 1;
      return innerHeight;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const top = stepTop - scrolled;
      const boxTop = top + boxesDown;
      if (this.classList.contains('long')) return { top: boxTop, bottom: boxTop + 100 } as DOMRect;
      if (this.classList.contains('box')) return { top: boxTop, bottom: boxTop + 50 } as DOMRect;
      if (this.classList.contains('end')) return { bottom: boxTop + 100 + endBelow() } as DOMRect;
      if (this.classList.contains('aside'))
        return { height: Number(this.dataset['height']) } as DOMRect;
      if (this.classList.contains('card')) return { bottom: boxTop + 100 + BELOW + 30 } as DOMRect;
      return { top, bottom: top } as DOMRect;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreWindow();
    Reflect.deleteProperty(window, 'ResizeObserver');
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  async function render(prepare?: (host: Host) => void): Promise<ComponentFixture<Host>> {
    const fixture = TestBed.createComponent(Host);
    prepare?.(fixture.componentInstance);
    await fixture.whenStable();
    return fixture;
  }

  function room(fixture: ComponentFixture<Host>): number | null {
    return fixture.componentInstance.room();
  }

  function installResizeObserver(): {
    observed: Element[];
    disconnected: boolean;
    resized: () => void;
  } {
    const observer = { observed: [] as Element[], disconnected: false, resized: (): void => {} };
    window.ResizeObserver = class implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        observer.resized = () => {
          callback([], this);
        };
      }
      observe(target: Element): void {
        observer.observed.push(target);
      }
      unobserve(): void {}
      disconnect(): void {
        observer.disconnected = true;
      }
    };
    return observer;
  }

  it('leaves the boxes what the screen has under their top, less what goes below the longest one and 10 px', async () => {
    const fixture = await render();

    // 600 − 10 − 400 − 100.
    expect(room(fixture)).toBe(90);
  });

  it('leaves out of what goes below the boxes the tallest of the boxes set aside', async () => {
    const fixture = TestBed.createComponent(HostWithAside);
    await fixture.whenStable();

    // 600 − 10 − 400 − (100 − 40).
    expect(fixture.componentInstance.room()).toBe(130);
  });

  it('gives whole pixels, never one too many', async () => {
    innerHeight = 600.5;
    const fixture = await render();

    expect(room(fixture)).toBe(90);
  });

  it('takes a hair under a whole pixel, as the browser reports a box that moves, for that pixel', async () => {
    innerHeight = 599.99997;
    const fixture = await render();

    expect(room(fixture)).toBe(90);
  });

  it('counts from the top of the page, wherever the step is and however far the page is scrolled', async () => {
    // The step starts 300 px down the page: 120 px down a block that starts 180 px down.
    stepTop = 300;
    scrolled = 50;
    innerHeight = 1000;
    const fixture = TestBed.createComponent(Host);
    const host = fixture.nativeElement as HTMLElement;
    const block = host.parentElement!;
    Object.defineProperty(host, 'offsetTop', { configurable: true, value: 120 });
    Object.defineProperty(host, 'offsetParent', { configurable: true, value: block });
    Object.defineProperty(block, 'offsetTop', { configurable: true, value: 180 });
    await fixture.whenStable();

    // 1000 − 10 − (300 + 400) − 100.
    expect(room(fixture)).toBe(190);
  });

  it('measures the boxes of a step in a stack as they will be once the stack is still: the steps above folded, the card grown', async () => {
    // While the stack moves, the boxes start 250 px down the page and their step ends 40 px above
    // their bottom; once still, 152 px down and 100 px under it.
    boxesDown = 100;
    let held = false;
    const hold = new TestTransition('padding-top');
    hold.cancel = () => {
      held = false;
    };
    HTMLElement.prototype.animate = function (this: HTMLElement) {
      held ||= this.matches('section.step.card');
      return hold;
    };
    const still = (): boolean => held;
    vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
      return this.matches('section.step.card')
        ? [new TestTransition('padding-top', { paddingTop: '55px' })]
        : [];
    });
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches('app-boxes') ? (still() ? 52 : 150) : 0;
    });
    endBelow = () => (still() ? BELOW : -40);
    const fixture = TestBed.createComponent(Stack);
    await fixture.whenStable();
    const boxes = fixture.debugElement.query(By.directive(StackedBoxes))
      .componentInstance as StackedBoxes;

    // 600 − 10 − (52 + 100) − 100.
    expect(boxes.room()).toBe(338);
    expect(held).toBe(false);
  });

  it('gives no room while it is not active, and measures once it is', async () => {
    const fixture = await render((host) => {
      host.active.set(false);
    });
    expect(room(fixture)).toBeNull();

    fixture.componentInstance.active.set(true);
    await fixture.whenStable();
    expect(room(fixture)).toBe(90);

    fixture.componentInstance.active.set(false);
    await fixture.whenStable();
    expect(room(fixture)).toBeNull();
  });

  it('measures the page as the render that changed what it reads leaves it, once what moves parts in it has run', async () => {
    const fixture = await render((host) => {
      host.active.set(false);
    });

    // In the same render, a part that goes is taken out of the flow: the boxes start 50 px higher.
    TestBed.runInInjectionContext(() => {
      afterNextRender(() => {
        boxesDown = 350;
      });
    });
    fixture.componentInstance.active.set(true);
    await fixture.whenStable();

    // 600 − 10 − 350 − 100.
    expect(room(fixture)).toBe(140);
  });

  it('gives no room while the boxes are not on the page', async () => {
    const fixture = await render((host) => {
      host.boxes.set(false);
    });

    expect(room(fixture)).toBeNull();
  });

  it('gives no room while what ends the step is not on the page', async () => {
    const fixture = await render((host) => {
      host.end.set(false);
    });

    expect(room(fixture)).toBeNull();
  });

  it('keeps the room it measured while the boxes or what ends the step are off the page, and measures again once they are back', async () => {
    const observer = installResizeObserver();
    const fixture = await render();
    expect(room(fixture)).toBe(90);

    // The step changes size as they go.
    fixture.componentInstance.boxes.set(false);
    await fixture.whenStable();
    observer.resized();
    await fixture.whenStable();
    expect(room(fixture)).toBe(90);

    boxesDown = 300;
    fixture.componentInstance.boxes.set(true);
    await fixture.whenStable();
    observer.resized();
    await fixture.whenStable();
    // 600 − 10 − 300 − 100.
    expect(room(fixture)).toBe(190);

    fixture.componentInstance.end.set(false);
    await fixture.whenStable();
    observer.resized();
    await fixture.whenStable();
    expect(room(fixture)).toBe(190);
  });

  it('reports no error while the boxes or what ends the step are off the page', async () => {
    const handleError = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: ErrorHandler, useValue: { handleError } }],
    });
    const observer = installResizeObserver();
    const fixture = await render();

    fixture.componentInstance.boxes.set(false);
    await fixture.whenStable();
    observer.resized();
    await fixture.whenStable();
    fixture.componentInstance.boxes.set(true);
    fixture.componentInstance.end.set(false);
    await fixture.whenStable();
    observer.resized();
    await fixture.whenStable();

    expect(handleError).not.toHaveBeenCalled();
  });

  it('measures down to what the step is in, when that is what ends it', async () => {
    const card = document.createElement('div');
    card.className = 'card';
    const fixture = TestBed.createComponent(HostInCard);
    card.append(fixture.nativeElement as HTMLElement);
    document.body.append(card);
    await fixture.whenStable();

    // 600 − 10 − 400 − 130.
    expect(fixture.componentInstance.room()).toBe(60);
    card.remove();
  });

  it('measures again when the window changes height', async () => {
    const fixture = await render();

    innerHeight = 2000;
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();

    expect(room(fixture)).toBe(1490);
  });

  it('measures again when the host, anything it is in or the page changes size', async () => {
    const observer = installResizeObserver();
    const stack = document.createElement('div');
    document.body.append(stack);
    const fixture = TestBed.createComponent(Host);
    stack.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
    expect(observer.observed).toEqual([
      fixture.nativeElement,
      stack,
      document.body,
      document.documentElement,
    ]);

    // A step above grows: the boxes now start 30 px lower, then 60.
    boxesDown = 430;
    observer.resized();
    await fixture.whenStable();
    expect(room(fixture)).toBe(60);

    boxesDown = 460;
    observer.resized();
    await fixture.whenStable();
    expect(room(fixture)).toBe(30);
    stack.remove();
  });

  describe('while the box it is in glides', () => {
    let clock: MotionClock;

    beforeEach(() => {
      // A part that leaves is held on the page by Angular's leave animations, off in tests by
      // default.
      TestBed.configureTestingModule({ animationsEnabled: true });
      installTestScreen();
      clock = installMotionClock();
      const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
      const drawn = rect.getMockImplementation();
      installHeights();
      // Where the test says, and as tall as their parts say.
      const tall = rect.getMockImplementation();
      rect.mockImplementation(function (this: HTMLElement) {
        const { top, bottom } = drawn?.call(this) ?? new DOMRect();
        const { height } = tall?.call(this) ?? new DOMRect();
        if (!this.classList.contains('card')) return { top, bottom, height } as DOMRect;
        const boxesTop = stepTop - scrolled + boxesDown;
        return { top, bottom: boxesTop + height + BELOW + 30, height } as DOMRect;
      });
    });

    afterEach(() => {
      clock.uninstall();
    });

    it('measures down to the card it is in as the card will be once still', async () => {
      innerHeight = 1000;
      const observer = installResizeObserver();
      await TestBed.inject(Motion).load();
      const fixture = TestBed.createComponent(Swapping);
      await fixture.whenStable();
      fixture.componentInstance.coming.set(true);
      await fixture.whenStable();
      const step = fixture.debugElement.query(By.directive(ComingStep))
        .componentInstance as ComingStep;

      observer.resized();
      await fixture.whenStable();
      // 1000 − 10 − 400 − (130 + 200): the card will be 200 px taller once its box is still.
      expect(step.room()).toBe(260);

      clock.advance(400);
      observer.resized();
      await fixture.whenStable();
      expect(step.room()).toBe(260);
    });

    it('measures the boxes that a box around them glides as they will be once it is still', async () => {
      const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
      const placed = rect.getMockImplementation();
      rect.mockImplementation(function (this: HTMLElement) {
        const drawn = placed?.call(this) ?? new DOMRect();
        const around = this.parentElement?.querySelector('.window');
        if (!this.classList.contains('end') || !around) return drawn;
        const top = stepTop - scrolled + boxesDown;
        const bottom = top + around.getBoundingClientRect().height + BELOW;
        return { top: drawn.top, bottom, height: drawn.height } as DOMRect;
      });
      const drawing = installDrawingObserver();
      await TestBed.inject(Motion).load();
      const fixture = TestBed.createComponent(HostWithGlidingBoxes);
      await fixture.whenStable();
      drawing.draw();
      await fixture.whenStable();
      // 600 − 10 − 400 − (60 + 100 − 100).
      expect(fixture.componentInstance.room()).toBe(130);

      fixture.componentInstance.page.set(2);
      await fixture.whenStable();
      drawing.draw();
      await fixture.whenStable();
      // 600 − 10 − 400 − (100 + 100 − 100), while the box still glides from 60 px.
      expect(fixture.componentInstance.room()).toBe(90);
    });

    it('leaves out of what goes below the boxes a box set aside as tall as it will be once still', async () => {
      const drawing = installDrawingObserver();
      await TestBed.inject(Motion).load();
      const fixture = TestBed.createComponent(HostWithGrowingAside);
      await fixture.whenStable();
      drawing.draw();
      await fixture.whenStable();
      // 600 − 10 − 400 − (100 − 44).
      expect(fixture.componentInstance.room()).toBe(134);

      fixture.componentInstance.asking.set(true);
      await fixture.whenStable();
      drawing.draw();
      await fixture.whenStable();
      // 600 − 10 − 400 − (100 − 60), while the aside still glides from 44 px.
      expect(fixture.componentInstance.room()).toBe(150);
    });
  });

  it('stops listening once its component is gone', async () => {
    const observer = installResizeObserver();
    const fixture = await render();
    const reads = heightReads;

    fixture.destroy();
    window.dispatchEvent(new Event('resize'));

    expect(heightReads).toBe(reads);
    expect(observer.disconnected).toBe(true);
  });
});
