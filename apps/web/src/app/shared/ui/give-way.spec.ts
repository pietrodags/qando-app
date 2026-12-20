import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { Subscription } from 'rxjs';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import {
  type ScrollingPage,
  TestTransition,
  installScrollingPage,
  removeScrollingPage,
} from '../../../test/scrolling-page';
import { GiveWay } from './give-way';
import { LoadingState } from './loading-state';
import { Motion } from './motion';
import { Step, StepStack } from './step-stack';

@Component({
  imports: [GiveWay, LoadingState],
  template: `
    <button class="outside">Fuera</button>
    @if (open()) {
      <main>
        @if (done()) {
          <p class="done" appGiveWay>Hecho</p>
        } @else if (waiting()) {
          <app-loading-state />
        } @else {
          <form appGiveWay>
            <button type="button" class="inside">Dentro</button>
          </form>
        }
      </main>
    }
  `,
})
class Page {
  readonly open = signal(true);
  readonly done = signal(false);
  readonly waiting = signal(false);
}

@Component({
  imports: [GiveWay, Step, StepStack],
  template: `
    <main>
      @if (done()) {
        <p class="done" appGiveWay data-height="120">Hecho</p>
      } @else if (steps()) {
        <app-step-stack appGiveWay [current]="1">
          <ng-template appStep="paso 1"><p data-height="300">Tu nombre</p></ng-template>
        </app-step-stack>
      } @else {
        <form appGiveWay data-height="300"></form>
      }
    </main>
  `,
})
class CardsPage {
  readonly done = signal(false);
  readonly steps = signal(false);
}

@Component({
  imports: [GiveWay],
  template: `
    <main>
      @if (done()) {
        <p class="done" appGiveWay>Hecho</p>
      }
      @if (!done()) {
        <form appGiveWay></form>
      }
    </main>
  `,
})
class BackAndForthPage {
  readonly done = signal(false);
}

describe('GiveWay, put back as it leaves', () => {
  let fixture: ComponentFixture<BackAndForthPage>;
  let fades: TestTransition[];

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    TestBed.configureTestingModule({
      animationsEnabled: true,
      providers: [provideI18n(), provideRouter([])],
    });
    installTestScreen();
    installScrollingPage(0);
    fades = [];
    HTMLElement.prototype.animate = vi.fn<HTMLElement['animate']>(() => {
      const fade = new TestTransition('opacity');
      fades.push(fade);
      return fade;
    });
    fixture = TestBed.createComponent(BackAndForthPage);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    vi.restoreAllMocks();
    vi.useRealTimers();
    removeScrollingPage();
  });

  function forms(): HTMLFormElement[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll('form')];
  }

  it('stays until its fade ends, though the page puts it back meanwhile', async () => {
    const [leaving] = forms();
    fixture.componentInstance.done.set(true);
    await fixture.whenStable();

    fixture.componentInstance.done.set(false);
    await fixture.whenStable();

    const [, back] = forms();
    expect(forms()).toEqual([leaving, back]);

    for (const fade of fades) fade.finish();
    await new Promise((resolve) => setTimeout(resolve));

    expect(forms()).toEqual([back]);
  });
});

describe('GiveWay', () => {
  let fixture: ComponentFixture<Page>;
  let page: ScrollingPage;
  let fade: TestTransition;
  let animate: ReturnType<typeof vi.fn<HTMLElement['animate']>>;
  let opening: Promise<boolean>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    // What leaves is held on the page by Angular's leave animations, off in tests by default.
    TestBed.configureTestingModule({
      animationsEnabled: true,
      providers: [
        provideI18n(),
        provideRouter([
          { path: 'other', children: [] },
          { path: 'slow', children: [], canActivate: [() => opening] },
        ]),
      ],
    });
    installTestScreen();
    page = installScrollingPage(0);
    fade = new TestTransition('opacity');
    animate = vi.fn<HTMLElement['animate']>(() => fade);
    HTMLElement.prototype.animate = animate;
    fixture = TestBed.createComponent(Page);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    vi.restoreAllMocks();
    vi.useRealTimers();
    removeScrollingPage();
  });

  function find(selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(selector);
  }

  async function finish(): Promise<void> {
    fixture.componentInstance.done.set(true);
    await fixture.whenStable();
  }

  async function settled(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
  }

  it('stays on the page, out of reach, as another takes its place', async () => {
    await finish();

    expect(find('.done')).not.toBeNull();
    expect(find('form')?.inert).toBe(true);
  });

  it('is whole until the other is nearly so, then fades, and goes once it has', async () => {
    await finish();

    expect(animate.mock.contexts).toEqual([find('form')]);
    expect(animate.mock.calls).toEqual([
      [
        [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }],
        { duration: 500, easing: 'ease-in-out', fill: 'forwards' },
      ],
    ]);
    await settled();
    expect(find('form')).not.toBeNull();

    fade.finish();
    await settled();

    expect(find('form')).toBeNull();
    expect(find('.done')).not.toBeNull();
  });

  it('has the pieces of a card that arrives in its place wait for its words to be covered', async () => {
    await finish();

    expect(find('.done')?.style.getPropertyValue('--q-arrive-wait')).toBe(
      'var(--q-duration-quick)',
    );
    expect(find('main')?.style.getPropertyValue('--q-arrive-wait')).toBe('');
  });

  it('goes also when its fade is cut short', async () => {
    await finish();

    fade.cancel();
    await settled();

    expect(find('form')).toBeNull();
  });

  it('stays though something in it ends a motion of its own meanwhile', async () => {
    await finish();

    find('.inside')?.dispatchEvent(new Event('animationend', { bubbles: true }));
    await settled();

    expect(find('form')).not.toBeNull();
  });

  it('lets go of the focus, as what leaves the page does', async () => {
    find('.inside')?.focus();

    await finish();

    expect(document.activeElement).toBe(document.body);
  });

  it('leaves alone the focus on something else', async () => {
    find('.outside')?.focus();

    await finish();

    expect(document.activeElement).toBe(find('.outside'));
  });

  it('leaves the page where it is once the person goes to another', async () => {
    page.scroll(300);
    await finish();
    fade.at(0.5);
    vi.advanceTimersToNextFrame();

    await TestBed.inject(Router).navigateByUrl('/other');
    page.scroll(200);
    fade.at(0.75);
    vi.advanceTimersToNextFrame();

    expect(page.y()).toBe(200);
  });

  it('leaves the page where it is also as the other, asked for before, opens', async () => {
    let open = (): void => undefined;
    opening = new Promise((resolve) => {
      open = () => {
        resolve(true);
      };
    });
    const opened = TestBed.inject(Router).navigateByUrl('/slow');
    await settled();
    page.scroll(300);
    fixture.componentInstance.done.set(true);
    TestBed.tick();

    open();
    await opened;
    page.scroll(200);
    fade.at(0.75);
    vi.advanceTimersToNextFrame();

    expect(page.y()).toBe(200);
  });

  it('does not listen to where the person goes once it has gone', async () => {
    const { events } = TestBed.inject(Router);
    const listened = vi.spyOn(events, 'subscribe');
    await finish();

    fade.finish();
    await settled();

    expect(listened.mock.results.map(({ value }) => (value as Subscription).closed)).toEqual([
      true,
    ]);
  });

  it('takes the page to its top as it fades, and goes once it is there', async () => {
    page.scroll(300);

    await finish();
    fade.at(0.5);
    vi.advanceTimersToNextFrame();
    expect(page.y()).toBe(150);

    fade.finish();
    await settled();
    expect(find('form')).not.toBeNull();

    vi.advanceTimersToNextFrame();
    await settled();
    expect(page.y()).toBe(0);
    expect(find('form')).toBeNull();
  });

  it('goes at once with reduced motion, the page at its top', async () => {
    installTestScreen({ '(prefers-reduced-motion: reduce)': true });
    page.scroll(300);
    find('.inside')?.focus();

    await finish();

    expect(document.activeElement).toBe(document.body);
    expect(find('form')).toBeNull();
    expect(find('.done')).not.toBeNull();
    expect(page.y()).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });

  it('goes at once as the page only waits for what comes, the page where it is', async () => {
    page.scroll(300);

    fixture.componentInstance.waiting.set(true);
    await fixture.whenStable();

    expect(find('form')).toBeNull();
    expect(page.y()).toBe(300);
    expect(animate).not.toHaveBeenCalled();
  });

  it('goes at once with the page it is in, also under what gave way to it', async () => {
    await finish();
    page.scroll(300);

    fixture.componentInstance.open.set(false);
    await fixture.whenStable();

    expect(animate).toHaveBeenCalledOnce();
  });

  it('goes at once with the page it is in, with nothing to give way to', async () => {
    page.scroll(300);

    fixture.componentInstance.open.set(false);
    await fixture.whenStable();

    expect(find('main')).toBeNull();
    expect(page.y()).toBe(300);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('GiveWay, as one card with what takes its place', () => {
  let fixture: ComponentFixture<CardsPage>;
  let clock: MotionClock;
  let fades: TestTransition[];

  beforeEach(async () => {
    TestBed.configureTestingModule({ animationsEnabled: true, providers: [provideRouter([])] });
    installTestScreen();
    installScrollingPage(0);
    installHeights();
    clock = installMotionClock();
    fades = [];
    HTMLElement.prototype.animate = vi.fn<HTMLElement['animate']>(() => {
      const fade = new TestTransition('opacity');
      fades.push(fade);
      return fade;
    });
    await TestBed.inject(Motion).load();
  });

  afterEach(() => {
    clock.uninstall();
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    vi.restoreAllMocks();
    removeScrollingPage();
  });

  async function opened(steps: boolean): Promise<void> {
    fixture = TestBed.createComponent(CardsPage);
    fixture.componentInstance.steps.set(steps);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
  }

  function find(selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(selector);
  }

  function drawn(selector: string): number | undefined {
    return find(selector)?.getBoundingClientRect().height;
  }

  async function show(done: boolean): Promise<void> {
    fixture.componentInstance.done.set(done);
    await fixture.whenStable();
  }

  it('glides from its height to that of the card that takes its place', async () => {
    await opened(false);

    await show(true);

    expect(drawn('.done')).toBe(300);
    expect(drawn('form')).toBe(300);

    clock.advance(400);

    expect(drawn('.done')).toBe(120);
    expect(drawn('form')).toBe(120);
  });

  it('glides by the card of the current step where steps give way or come', async () => {
    await opened(true);

    await show(true);

    expect(drawn('.done')).toBe(300);
    expect(find('app-step-stack .card')?.style.height).toBe('300px');

    clock.advance(400);
    await show(false);

    expect(drawn('app-step-stack:not([inert]) .card')).toBe(120);
  });

  it('keeps the room the page had until it goes, for a page scrolled down not to be cut short', async () => {
    await opened(false);

    await show(true);

    expect(find('main')?.style.minHeight).toBe('420px');

    clock.advance(400);
    fades[0]?.finish();
    await new Promise((resolve) => setTimeout(resolve));

    expect(find('form')).toBeNull();
    expect(find('main')?.style.minHeight).toBe('');
  });

  it('leaves the room alone once a card that came gives way in its turn', async () => {
    await opened(false);
    await show(true);
    clock.advance(400);

    await show(false);
    const room = find('main')?.style.minHeight;
    fades[0]?.finish();
    await new Promise((resolve) => setTimeout(resolve));

    // The heights' stand-in adds up the cards in the box, the form still fading among them.
    expect(room).toBe('540px');
    expect(find('main')?.style.minHeight).toBe(room);
  });
});
