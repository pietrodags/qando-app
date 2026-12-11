import { Component, type Type, forwardRef, signal, viewChild } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { literalValues } from '../../../styles/token-usage';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Grow, Motion } from '../../shared/ui/motion';
import { CardLens } from './card-lens';
import { type Actor, Demo, DemoCard, type Slide, type Turn } from './demo-card';
import styles from './demo-card.scss' with { loader: 'text' };
import type { Shot } from './lens-pose';

@Component({
  selector: 'app-test-demo',
  template: `<p class="target">{{ shown() }}</p>`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => TestDemo) }],
})
class TestDemo extends Demo {
  static actor: Actor | null = null;
  readonly shown = signal('');
  resets = 0;
  override readonly slides: readonly Slide[] = ['one', 'two', 'three'].map((name) => ({
    phrase: `phrase ${name}`,
    show: () => {
      this.shown.set(`slide ${name}`);
    },
  }));

  override reset(): void {
    this.resets += 1;
    this.shown.set('first');
  }

  override async play(actor: Actor): Promise<void> {
    TestDemo.actor = actor;
    await actor.type(
      'ab',
      (soFar) => {
        this.shown.set(soFar);
      },
      100,
    );
    await actor.click(target());
    this.shown.set('done');
  }
}

@Component({
  imports: [CardLens, DemoCard, TestDemo],
  template: `<app-card-lens [shot]="shot">
    <app-demo-card [turn]="turn()"><app-test-demo /></app-demo-card>
  </app-card-lens>`,
})
class Host {
  readonly shot: Shot = { focus: '', at: 0, zoom: 1, tilt: { x: 0, y: 0, z: 0 }, distance: 1 };
  readonly turn = signal<Turn>('rest');
}

@Component({
  selector: 'app-still-demo',
  template: `<p class="target">{{ shown() }}</p>`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => StillDemo) }],
})
class StillDemo extends Demo {
  static actor: Actor;
  readonly shown = signal('');
  override readonly ownCard = signal(false);
  override readonly slides = [];

  override reset(): void {
    this.shown.set('first');
  }

  override rest(): void {
    this.shown.set('at rest');
  }

  override firstPhrase(): string {
    return 'first phrase';
  }

  override play(actor: Actor): Promise<void> {
    StillDemo.actor = actor;
    return new Promise(() => undefined);
  }
}

@Component({
  selector: 'app-still-host',
  imports: [DemoCard, StillDemo],
  template: `<app-demo-card [turn]="turn()"><app-still-demo /></app-demo-card>`,
})
class StillHost {
  readonly turn = signal<Turn>('rest');
}

function target(): Element {
  return document.querySelector('.target')!;
}

describe('DemoCard', () => {
  let fixture: ComponentFixture<Pick<Host, 'turn'>>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    installTestScreen();
    HTMLElement.prototype.animate = () => ({ finished: new Promise(() => undefined) }) as never;
    fixture = show(Host);
  });

  afterEach(() => {
    fixture.destroy();
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function show<T>(type: Type<T>): ComponentFixture<T> {
    const created = TestBed.createComponent(type);
    created.detectChanges();
    return created;
  }

  function demo(): TestDemo {
    return fixture.debugElement.query((found) => found.componentInstance instanceof TestDemo)
      .componentInstance as TestDemo;
  }

  async function turn(to: Turn): Promise<void> {
    fixture.componentInstance.turn.set(to);
    await pass(0);
  }

  async function pass(ms: number): Promise<void> {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  function shownInAll(): (string | null)[] {
    return [...document.querySelectorAll('.target')].map(({ textContent }) => textContent);
  }

  function element(selector: string): HTMLElement {
    return (fixture.nativeElement as HTMLElement).querySelector(selector)!;
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(styles)).toEqual([]);
  });

  it("gives its place to a demo's own card while it has one", () => {
    const still = show(StillHost);
    const face = (still.nativeElement as HTMLElement).querySelector('.face')!;
    const { ownCard } = still.debugElement.query(
      (found) => found.componentInstance instanceof StillDemo,
    ).componentInstance as StillDemo;
    expect(face.classList).not.toContain('bare');
    expect(element('.face').classList).not.toContain('bare');

    ownCard.set(true);
    still.detectChanges();
    expect(face.classList).toContain('bare');
  });

  it('is nothing to the keyboard, the mouse and screen readers', () => {
    expect(element('.face').hasAttribute('inert')).toBe(true);
    expect(element('.face').getAttribute('aria-hidden')).toBe('true');
    expect(element('.face').textContent).toContain(target().textContent);
  });

  it('shows its first state at rest', async () => {
    await pass(5000);

    expect(target().textContent).toBe('first');
    expect(demo().resets).toBe(1);
  });

  it('shows at rest what its demo has for it, and starts each play from its own', async () => {
    fixture.destroy();
    const still = show(StillHost);
    const shown = (): string | null =>
      (still.nativeElement as HTMLElement).querySelector('.target')!.textContent;
    still.detectChanges();
    expect(shown()).toBe('at rest');

    still.componentInstance.turn.set('play');
    still.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    still.detectChanges();
    expect(shown()).toBe('first');
    still.destroy();
  });

  it.each([
    ['a mouse', 0, false],
    ['a finger, which rests on what it drags first', 500, true],
  ])('drags with %s', async (_, rests, touch) => {
    installTestScreen({ '(hover: none), (pointer: coarse)': touch });
    fixture.destroy();
    fixture = show(StillHost);
    await turn('play');
    await pass(150);
    const { actor } = StillDemo;
    expect(actor.touch).toBe(touch);
    const pointer = element('.pointer');
    const dragged = vi.fn();
    void actor.drag(target(), element('app-still-demo'), 300, { x: 0.5, y: 0.5 }).then(dragged);

    expect(pointer.style.transitionDuration).toBe('480ms, 250ms');
    await pass(479);
    expect(pointer.classList).not.toContain('down');
    await pass(1);
    expect(pointer.classList).toContain('down');
    await pass(140 + rests - 1);
    expect(pointer.style.transitionDuration).toBe('480ms, 250ms');
    await pass(1);
    expect(pointer.style.transitionDuration).toBe('300ms, 250ms');
    await pass(300 + 139);
    expect(pointer.classList).toContain('down');
    await pass(1);
    expect(pointer.classList).not.toContain('down');
    await pass(140);
    expect(dragged).toHaveBeenCalledOnce();
  });

  it('keeps the touches of its finger from the visitor’s page', async () => {
    const types = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    const inside: string[] = [];
    const outside: string[] = [];
    const listening = new AbortController();
    for (const type of types) {
      window.addEventListener(type, () => outside.push(type), { signal: listening.signal });
    }
    installTestScreen({ '(hover: none), (pointer: coarse)': true });
    fixture.destroy();
    fixture = show(StillHost);
    for (const type of types) target().addEventListener(type, () => inside.push(type));
    vi.spyOn(target(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 20));
    await turn('play');
    await pass(150);

    void StillDemo.actor.drag(target(), target(), 300);
    await pass(480 + 140 + 500 + 300 + 140);
    void StillDemo.actor.moveTo(target(), undefined, 0);
    await pass(140);
    void StillDemo.actor.down();
    await turn('pause');

    expect(new Set(inside)).toEqual(new Set(types));
    expect(outside).toEqual([]);
    listening.abort();
  });

  it('presses as slowly as it is asked to', async () => {
    fixture.destroy();
    fixture = show(StillHost);
    await turn('play');
    await pass(150);
    void StillDemo.actor.click(target(), undefined, 200);

    expect(element('.pointer').style.transitionDuration).toBe('200ms, 250ms');
  });

  it('plays what a person would do, letter by letter, again and again', async () => {
    await turn('play');
    await pass(149);
    expect(target().textContent).toBe('first');
    await pass(1);
    expect(target().textContent).toBe('a');
    await pass(99);
    expect(target().textContent).toBe('a');
    await pass(1);
    expect(target().textContent).toBe('ab');
    await pass(100 + 650 + 140 + 139);
    expect(target().textContent).toBe('ab');
    await pass(1);
    expect(target().textContent).toBe('done');
    await pass(899);
    expect(target().textContent).toBe('done');
    await pass(1);
    expect(target().textContent).toBe('first');
    await pass(150);
    expect(target().textContent).toBe('a');
  });

  it('types unevenly, as a person does', async () => {
    vi.mocked(Math.random).mockReturnValue(1);
    await turn('play');
    await pass(150);

    await pass(139);
    expect(target().textContent).toBe('a');
    await pass(1);
    expect(target().textContent).toBe('ab');
  });

  it('plays on when told to play again', async () => {
    await turn('play');
    await pass(250);
    await turn('play');

    expect(target().textContent).toBe('ab');
    expect(demo().resets).toBe(2);
  });

  it('moves a drawn pointer to what it presses, also while the card is drawn at another size', async () => {
    const face = element('.face');
    vi.spyOn(face, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 300, 200));
    Object.defineProperty(face, 'offsetWidth', { value: 600 });
    vi.spyOn(target(), 'getBoundingClientRect').mockReturnValue(new DOMRect(150, 90, 40, 20));
    const pointer = element('.pointer');
    expect(pointer.classList).not.toContain('shown');

    await turn('play');
    await pass(350);

    expect(pointer.classList).toContain('shown');
    expect(pointer.style.transform).toBe('translate(140px, 100px)');
    expect(pointer.style.transitionDuration).toBe('650ms, 250ms');
    await pass(650);
    expect(pointer.classList).toContain('down');
    await pass(140);
    expect(pointer.classList).not.toContain('down');

    void TestDemo.actor!.moveTo(target(), { x: 1, y: 0 }, 200);
    expect(pointer.style.transform).toBe('translate(180px, 80px)');
    expect(pointer.style.transitionDuration).toBe('200ms, 250ms');
  });

  it('waits below its card for its first move', () => {
    const face = element('.face');
    fixture.destroy();
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50);

    fixture = show(Host);

    expect(element('.face')).not.toBe(face);
    expect(element('.pointer').style.transform).toBe('translate(72px, 80px)');
  });

  it('stops where it is when paused, and its pointer goes', async () => {
    await turn('play');
    await pass(150 + 200 + 650);
    expect(element('.pointer').classList).toContain('down');

    await turn('pause');
    expect(element('.pointer').classList).not.toContain('shown');
    expect(element('.pointer').classList).not.toContain('down');
    await pass(5000);

    expect(target().textContent).toBe('ab');
  });

  it('stops what goes on by itself too when paused, and nothing that ends', async () => {
    const animation = (iterations: number) => ({
      effect: { getTiming: () => ({ iterations }) },
      pause: vi.fn<() => void>(),
    });
    const [endless, ending] = [animation(Infinity), animation(1)];
    await turn('play');
    const asked = vi
      .spyOn(element('.face'), 'getAnimations')
      .mockReturnValue([ending, endless] as never);

    await turn('pause');

    expect(asked).toHaveBeenCalledWith({ subtree: true });
    expect(endless.pause).toHaveBeenCalledOnce();
    expect(ending.pause).not.toHaveBeenCalled();
  });

  it('starts over when it plays after a pause', async () => {
    await turn('play');
    await pass(250);
    await turn('pause');

    await turn('play');
    expect(target().textContent).toBe('first');
    await pass(150);
    expect(target().textContent).toBe('a');
    await pass(2000);
    expect(target().textContent).not.toBe('first');
  });

  it('fades out what it ended with as it starts again', async () => {
    await turn('play');
    await pass(250);
    expect(shownInAll()).toEqual(['ab']);
    await pass(100 + 650 + 140 + 140 + 899);
    expect(shownInAll()).toEqual(['done']);

    await pass(1);

    expect(shownInAll()).toEqual(['first', 'done']);
  });

  it('fades out where it was stopped as it starts over', async () => {
    await turn('play');
    await pass(250);
    await turn('pause');

    await turn('play');

    expect(shownInAll()).toEqual(['first', 'ab']);
  });

  it('takes its pointer away before it starts again', async () => {
    await turn('play');
    await pass(250 + 100 + 650 + 140 + 139);
    expect(element('.pointer').classList).toContain('shown');

    await pass(1);

    expect(target().textContent).toBe('done');
    expect(element('.pointer').classList).not.toContain('shown');
  });

  it('fades to what its demo shows next, its pointer gone', async () => {
    await turn('play');
    await pass(350);
    expect(element('.pointer').classList).toContain('shown');

    TestDemo.actor!.fadeTo(() => {
      demo().shown.set('next');
    });
    await pass(0);

    expect(shownInAll()).toEqual(['next', 'ab']);
    expect(element('.pointer').classList).not.toContain('shown');
  });

  it('is at once what its demo shows next where it can draw no fade', async () => {
    fixture.destroy();
    const still = show(StillHost);
    still.componentInstance.turn.set('play');
    still.detectChanges();
    await vi.advanceTimersByTimeAsync(150);

    StillDemo.actor.fadeTo(() => {
      const { shown } = still.debugElement.query(
        (found) => found.componentInstance instanceof StillDemo,
      ).componentInstance as StillDemo;
      shown.set('next');
    });
    still.detectChanges();

    expect(shownInAll()).toEqual(['next']);
    still.destroy();
  });

  describe('once a tile again', () => {
    it('fades what it showed out over its first state', async () => {
      await turn('play');
      await pass(250);
      await turn('pause');
      expect(shownInAll()).toEqual(['ab']);

      await turn('rest');

      expect(shownInAll()).toEqual(['first', 'ab']);
    });

    it('stops playing too when it was not paused before', async () => {
      await turn('play');
      await pass(250);
      await turn('rest');
      await pass(5000);

      expect(target().textContent).toBe('first');
    });

    it('fades nothing out when it has not played since', async () => {
      await turn('pause');
      await turn('rest');

      expect(shownInAll()).toEqual(['first']);
      expect(demo().resets).toBe(1);
    });
  });

  function says(): string {
    const card = fixture.debugElement.query(By.directive(DemoCard));
    return (card.componentInstance as DemoCard).says();
  }

  describe('what its hand is doing', () => {
    beforeEach(() => {
      fixture.destroy();
      fixture = show(StillHost);
    });

    it('is what its step asks for, with a demo that says no other', async () => {
      fixture.destroy();
      fixture = show(Host);
      await turn('play');

      expect(says()).toBe('asks');
    });

    it('is the first that the demo has, until its hand does another', async () => {
      expect(says()).toBe('first phrase');

      await turn('play');
      await pass(3000);
      expect(says()).toBe('first phrase');

      void StillDemo.actor.say('second phrase');
      await pass(0);
      expect(says()).toBe('second phrase');
    });

    it('stays for as long as it takes to read, the hand waiting', async () => {
      await turn('play');
      await pass(150);
      const said = vi.fn();
      void StillDemo.actor.say('second phrase').then(said);
      await pass(2049);
      expect(says()).toBe('first phrase');
      expect(said).not.toHaveBeenCalled();

      await pass(1);
      expect(says()).toBe('second phrase');
      expect(said).toHaveBeenCalledOnce();

      await pass(1000);
      void StillDemo.actor.say('third phrase');
      await pass(1199);
      expect(says()).toBe('second phrase');
      await pass(1);
      expect(says()).toBe('third phrase');
    });

    it('starts again from the first with each play', async () => {
      await turn('play');
      await pass(3000);
      void StillDemo.actor.say('second phrase');
      await pass(0);
      await turn('pause');
      await pass(3000);
      expect(says()).toBe('second phrase');

      await turn('play');
      expect(says()).toBe('first phrase');
      await pass(150);
      void StillDemo.actor.say('second phrase');
      await pass(2049);
      expect(says()).toBe('first phrase');
      await pass(1);
      expect(says()).toBe('second phrase');
    });

    it('is the first again once a tile', async () => {
      await turn('play');
      await pass(3000);
      void StillDemo.actor.say('second phrase');
      await pass(0);
      await turn('rest');

      expect(says()).toBe('first phrase');
    });

    it('is no more than was said when its turn ends before another is', async () => {
      await turn('play');
      await pass(150);
      StillDemo.actor.say('second phrase').catch(() => undefined);
      await turn('pause');
      await pass(5000);

      expect(says()).toBe('first phrase');
    });
  });

  describe('with less motion', () => {
    beforeEach(() => {
      installTestScreen({ '(prefers-reduced-motion: reduce)': true });
    });

    it('passes as slides, each for long enough to be read, again and again', async () => {
      const passed: (string | null)[][] = [];

      await turn('play');
      for (let slide = 0; slide < 4; slide++) {
        await pass(2999);
        passed.push([says(), target().textContent]);
        await pass(1);
      }

      expect(passed).toEqual([
        ['phrase one', 'slide one'],
        ['phrase two', 'slide two'],
        ['phrase three', 'slide three'],
        ['phrase one', 'slide one'],
      ]);
      expect(demo().resets).toBe(1);
    });

    it('fades each slide out over the next one, with no pointer', async () => {
      await turn('play');
      expect(shownInAll()).toEqual(['slide one', 'first']);
      expect(element('.pointer').classList).not.toContain('shown');

      await pass(3000);
      expect(shownInAll()).toEqual(['slide two', 'slide one', 'first']);
      expect(element('.pointer').classList).not.toContain('shown');
    });

    it('stays on its slide when paused, and starts over from the first', async () => {
      await turn('play');
      await pass(3000);
      await turn('pause');
      await pass(9000);
      expect([says(), target().textContent]).toEqual(['phrase two', 'slide two']);

      await turn('play');
      expect([says(), target().textContent]).toEqual(['phrase one', 'slide one']);
    });

    it('is as its tile shows it again once a tile', async () => {
      await turn('play');
      await pass(3000);

      await turn('rest');
      await pass(9000);

      expect([says(), target().textContent]).toEqual(['asks', 'first']);
    });

    it('stays as it is with a demo of no slides', async () => {
      fixture.destroy();
      fixture = show(StillHost);

      await turn('play');
      await pass(9000);

      expect([says(), target().textContent]).toEqual(['first phrase', 'at rest']);
    });
  });

  it('stops when the page goes', async () => {
    await turn('play');
    const { shown } = demo();
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(5000);

    expect(shown()).toBe('first');
  });
});

@Component({
  selector: 'app-growing-demo',
  imports: [Grow],
  template: `<div>
    <div [appGrow]="height()" [attr.data-height]="height()"></div>
  </div>`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => GrowingDemo) }],
})
class GrowingDemo extends Demo {
  readonly height = signal(100);
  override readonly slides = [];

  override reset(): void {
    this.height.set(100);
  }

  override play(): Promise<void> {
    return Promise.resolve();
  }
}

@Component({
  imports: [DemoCard, GrowingDemo],
  template: `<app-demo-card turn="rest"><app-growing-demo /></app-demo-card>`,
})
class GrowingHost {
  readonly card = viewChild.required(DemoCard);
  readonly demo = viewChild.required(GrowingDemo);
}

describe('DemoCard, of a demo that grows as it plays', () => {
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(async () => {
    installTestScreen();
    installHeights();
    clock = installMotionClock();
    resizes = installResizeObserver();
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    vi.useFakeTimers();
  });

  afterEach(() => {
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('tells how much taller it will be, its demo growing smoothly', () => {
    const fixture = TestBed.createComponent(GrowingHost);
    fixture.detectChanges();
    resizes.draw();
    const { card, demo } = fixture.componentInstance;
    expect(card().toGrow()).toBe(0);

    demo().height.set(140);
    fixture.detectChanges();
    expect(card().toGrow()).toBe(40);

    clock.advance(400);
    expect(card().toGrow()).toBe(0);
  });
});
