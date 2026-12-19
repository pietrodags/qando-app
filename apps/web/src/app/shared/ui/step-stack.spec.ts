import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { literalValues } from '../../../styles/token-usage';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { installResizeObserver } from '../../../test/resize-observer';
import {
  type ScrollingPage,
  TestTransition,
  installScrollingPage,
  removeScrollingPage,
} from '../../../test/scrolling-page';
import { Grow, Motion as Glides } from './motion';
import { Step, StepStack, cardOf } from './step-stack';
import stackStyles from './step-stack.scss' with { loader: 'text' };

@Component({
  imports: [Step, StepStack],
  template: `
    <app-step-stack [(current)]="current" [locked]="locked()">
      <ng-template appStep="paso 1"><p>Your name</p></ng-template>
      <ng-template appStep="paso 2"><p>Your days</p></ng-template>
      <ng-template appStep="paso 3"><p>Your times</p></ng-template>
    </app-step-stack>
  `,
})
class Host {
  readonly current = signal(1);
  readonly locked = signal(false);
}

@Component({
  imports: [Step, StepStack],
  template: `
    <app-step-stack [(current)]="current">
      <ng-template appStep="paso 1"><p>Your name</p></ng-template>
      <ng-template appStep="paso 2"><p>Your days</p></ng-template>
    </app-step-stack>
  `,
})
class BareHost {
  readonly current = signal(1);
}

@Component({
  selector: 'app-list',
  imports: [Grow],
  template: `<div [appGrow]="open()" [attr.data-height]="open() ? 455 : 344"></div>`,
})
class GrowingList {
  readonly open = signal(false);
}

@Component({
  imports: [Step, StepStack, GrowingList],
  template: `
    <app-step-stack [current]="2">
      <ng-template appStep="paso 1"><p>Your name</p></ng-template>
      <ng-template appStep="paso 2"><app-list /></ng-template>
    </app-step-stack>
  `,
})
class GlidingHost {}

class Motion {
  constructor(private readonly stable: () => Promise<void>) {}

  private finished: Promise<void> = Promise.resolve();
  private finish: (cut: boolean) => void = () => undefined;
  private running = false;

  start(): void {
    this.running = true;
    this.finished = new Promise((resolve, reject) => {
      this.finish = (cut) => {
        if (cut) reject(new DOMException('cut short', 'AbortError'));
        else resolve();
      };
    });
    this.finished.catch(() => undefined);
  }

  end(): Promise<void> {
    this.running = false;
    this.finish(false);
    return this.settled();
  }

  /** As the browser does when a transition is retargeted or removed. */
  cutShort(): Promise<void> {
    this.running = false;
    this.finish(true);
    return this.settled();
  }

  private async settled(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await this.stable();
  }

  animations(): Animation[] {
    return this.running ? [new RunningAnimation(this.finished)] : [];
  }
}

/**
 * One of the browser's animations, but not a transition (no `transitionProperty`), so never taken
 * for a body's fold.
 */
class RunningAnimation extends EventTarget implements Animation {
  readonly finished: Promise<Animation>;
  readonly ready: Promise<Animation> = Promise.resolve(this);
  currentTime: CSSNumberish | null = null;
  effect: AnimationEffect | null = null;
  id = '';
  oncancel = null;
  onfinish = null;
  onremove = null;
  readonly overallProgress = null;
  readonly pending = false;
  readonly playState = 'running';
  playbackRate = 1;
  readonly replaceState = 'active';
  startTime: CSSNumberish | null = null;
  timeline: AnimationTimeline | null = null;

  constructor(ends: Promise<void>) {
    super();
    this.finished = ends.then(() => this);
    this.finished.catch(() => undefined);
  }

  cancel(): void {}
  commitStyles(): void {}
  finish(): void {}
  pause(): void {}
  persist(): void {}
  play(): void {}
  reverse(): void {}
  updatePlaybackRate(): void {}
}

interface Hold {
  readonly element: Element;
  readonly keyframes: Keyframe[];
  cancelled: boolean;
}

class HeldAnimation extends RunningAnimation {
  constructor(private readonly hold: Hold) {
    super(new Promise(() => undefined));
  }

  override cancel(): void {
    this.hold.cancelled = true;
  }
}

describe('StepStack', () => {
  let fixture: ComponentFixture<Host>;

  let motion: Motion;

  beforeEach(async () => {
    motion = new Motion(() => fixture.whenStable());
    vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(() => motion.animations());
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  async function goTo(step: number): Promise<void> {
    fixture.componentInstance.current.set(step);
    await fixture.whenStable();
  }

  function tabs(): HTMLButtonElement[] {
    return Array.from(element().querySelectorAll<HTMLButtonElement>('button.tab'));
  }

  function steps(): HTMLElement[] {
    return Array.from(element().querySelectorAll<HTMLElement>('section.step'));
  }

  function cards(): HTMLElement[] {
    return Array.from(element().querySelectorAll<HTMLElement>('.card'));
  }

  async function press(tab: HTMLButtonElement | undefined): Promise<void> {
    tab?.click();
    await fixture.whenStable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(stackStyles)).toEqual([]);
  });

  it('moves every part of a step, going forward or back, in one time and on one curve', () => {
    const timings = new Set(stackStyles.match(/--q-step-[a-z-]*(?:duration|easing)/g));

    expect(timings).toEqual(new Set(['--q-step-duration', '--q-step-easing']));
  });

  it('shows the current step, labelled, and nothing of the steps after it', () => {
    const card = element().querySelector('.card');

    expect(card?.textContent).toContain('paso 1');
    expect(card?.textContent).toContain('Your name');
    expect(element().textContent).not.toContain('Your days');
    expect(element().textContent).not.toContain('paso 2');
    expect(tabs()).toEqual([]);
  });

  it('brings in a new card for each step, so every step change plays the entering motion', async () => {
    const first = element().querySelector('.card');

    await goTo(2);

    expect(element().querySelector('.card')).not.toBe(first);
  });

  it('leaves the focus where it is on the first step', () => {
    expect(document.activeElement).not.toBe(element().querySelector('.card'));
  });

  it('moves the focus to the new step, named by its label, when the step changes', async () => {
    await goTo(3);
    const card = element().querySelector<HTMLElement>('.card');

    expect(document.activeElement).toBe(card);
    expect(card?.getAttribute('aria-label')).toBe('paso 3');

    await goTo(2);

    expect(document.activeElement).toBe(element().querySelector('.card'));
  });

  it('moves the focus to the card when asked, for a change inside it that took the control pressed', async () => {
    await goTo(2);
    const content = element().querySelector<HTMLElement>('.card .content');
    content?.setAttribute('tabindex', '-1');
    content?.focus();

    fixture.debugElement.query(By.directive(StepStack)).injector.get(StepStack).focusCard();

    expect(document.activeElement).toBe(element().querySelector('.card'));
  });

  it('folds the steps before the current one into tabs that show only their label', async () => {
    await goTo(3);

    expect(tabs().map((tab) => tab.textContent.trim())).toEqual(['paso 1', 'paso 2']);
    expect(steps().map((step) => step.classList.contains('folded'))).toEqual([true, true, false]);
    expect(element().textContent).not.toContain('Your name');
    expect(element().querySelector('.card')?.textContent).toContain('Your times');
  });

  it('lets a page leave out `locked`: the tabs can be pressed', async () => {
    const bare = TestBed.createComponent(BareHost);
    await bare.whenStable();
    bare.componentInstance.current.set(2);
    await bare.whenStable();

    expect(
      (bare.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.tab')?.disabled,
    ).toBe(false);
  });

  it('goes back to a step when its tab is pressed', async () => {
    await goTo(3);

    tabs()[0]?.click();
    await fixture.whenStable();

    expect(fixture.componentInstance.current()).toBe(1);
    expect(element().querySelector('.card')?.textContent).toContain('Your name');
  });

  it('keeps the current step while locked: its tabs cannot be pressed', async () => {
    await goTo(3);
    fixture.componentInstance.locked.set(true);
    await fixture.whenStable();

    expect(tabs().map((tab) => tab.disabled)).toEqual([true, true]);
    tabs()[0]?.click();
    await fixture.whenStable();

    expect(fixture.componentInstance.current()).toBe(3);
  });

  it('shrinks each tab a little more the further back it is', async () => {
    await goTo(3);

    expect(steps().map((step) => step.style.getPropertyValue('--tab-depth'))).toEqual([
      '2',
      '1',
      '0',
    ]);
  });

  it('settles at once when nothing moves (reduced motion, or no animations at all)', async () => {
    delete (Element.prototype as Partial<Element>).getAnimations;
    await goTo(2);
    await goTo(3);
    await press(tabs()[0]);

    expect(steps()).toHaveLength(1);
    expect(element().textContent).not.toContain('Your days');
  });

  describe('while the step changes', () => {
    it('folds the step it leaves forward into its tab, its content showing until the fold ends', async () => {
      motion.start();
      await goTo(2);

      expect(tabs().map((tab) => tab.textContent.trim())).toEqual(['paso 1']);
      expect(steps()[0]?.textContent).toContain('Your name');
      expect(cards()).toEqual([steps()[1]]);
      expect(steps()[0]?.querySelector('.body')?.hasAttribute('inert')).toBe(true);

      await motion.end();

      expect(element().textContent).not.toContain('Your name');
    });

    it('fades out the steps after the one it goes back to, and removes them once they are gone', async () => {
      await goTo(3);
      motion.start();
      await press(tabs()[0]);

      expect(cards()).toEqual([steps()[0]]);
      expect(
        steps()
          .slice(1)
          .map((step) => step.classList.contains('leaving')),
      ).toEqual([true, true]);
      expect(
        steps()
          .slice(1)
          .map((step) => step.hasAttribute('inert')),
      ).toEqual([true, true]);
      expect(steps()[2]?.textContent).toContain('Your times');
      expect(element().textContent).not.toContain('Your days');

      await motion.end();

      expect(steps()).toHaveLength(1);
      expect(element().textContent).not.toContain('Your times');
    });

    it('fades out each step in the shape it had: a tab stays a tab, the card stays a card', async () => {
      await goTo(3);
      motion.start();
      await press(tabs()[0]);

      expect(steps().map((step) => step.classList.contains('folded'))).toEqual([
        false,
        true,
        false,
      ]);
    });

    it('grows the tab pressed back into the card: the same element, returning', async () => {
      await goTo(2);
      const first = steps()[0];
      motion.start();
      await press(tabs()[0]);

      expect(cards()).toEqual([first]);
      expect(first?.classList.contains('returning')).toBe(true);
      expect(first?.textContent).toContain('Your name');

      await motion.end();

      expect(first?.classList.contains('returning')).toBe(false);
      expect(steps()).toEqual([first]);
    });

    it('takes a new step change from where the running one is: no step is replaced and one card shows', async () => {
      await goTo(2);
      const [first, second] = steps();
      motion.start();
      await goTo(3);
      await press(tabs()[0]);

      expect(steps().slice(0, 2)).toEqual([first, second]);
      expect(cards()).toEqual([first]);
      expect(second?.classList.contains('leaving')).toBe(true);
      expect(second?.textContent).toContain('Your days');

      await motion.end();

      expect(steps()).toEqual([first]);
    });

    it('turns a step that is fading out back into the card when it is asked for again', async () => {
      await goTo(2);
      const second = steps()[1];
      motion.start();
      await press(tabs()[0]);
      await goTo(2);

      expect(cards()).toEqual([second]);
      expect(second?.classList.contains('leaving')).toBe(false);
      expect(second?.classList.contains('returning')).toBe(true);
      expect(second?.hasAttribute('inert')).toBe(false);
    });

    it('jumps forward several steps at once: a step jumped over shows only its tab', async () => {
      motion.start();
      await goTo(3);

      expect(tabs().map((tab) => tab.textContent.trim())).toEqual(['paso 1', 'paso 2']);
      expect(element().textContent).not.toContain('Your days');
      expect(cards()[0]?.textContent).toContain('Your times');
    });

    it('settles a motion that is cut short', async () => {
      motion.start();
      await goTo(2);

      await motion.cutShort();

      expect(element().textContent).not.toContain('Your name');
    });

    it('moves the focus to the card the tab grows back into', async () => {
      await goTo(2);
      motion.start();
      await press(tabs()[0]);

      expect(document.activeElement).toBe(cards()[0]);
      expect(cards()[0]?.getAttribute('aria-label')).toBe('paso 1');
    });
  });

  describe('the page', () => {
    let page: ScrollingPage;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
      page = installScrollingPage(0);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
      removeScrollingPage();
    });

    function frame(): void {
      vi.advanceTimersToNextFrame();
    }

    it('goes to its top when the step changes, forward and back', async () => {
      page.scroll(300);
      await goTo(2);

      expect(page.y()).toBe(0);

      page.scroll(300);
      await press(tabs()[0]);

      expect(page.y()).toBe(0);
    });

    it('stays where it is as the stack first shows', async () => {
      page.scroll(300);
      const bare = TestBed.createComponent(BareHost);
      await bare.whenStable();

      expect(page.y()).toBe(300);
    });

    describe('gliding', () => {
      function foldOf(n: number, ...others: TestTransition[]): TestTransition {
        const fold = new TestTransition();
        const body = steps()[n - 1]?.querySelector('.body');
        vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (
          this: Element,
        ): Animation[] {
          const running = [...others, fold].filter(({ playState }) => playState === 'running');
          return [...motion.animations(), ...(this === body ? running : [])];
        });
        return fold;
      }

      it('glides along the fold of the step it leaves going forward', async () => {
        page.scroll(300);
        const fold = foldOf(1);
        await goTo(2);

        fold.at(0.5);
        frame();
        expect(page.y()).toBe(150);

        fold.finish();
        frame();
        expect(page.y()).toBe(0);
      });

      it('glides along the fold, not along the other motions of the body', async () => {
        page.scroll(300);
        const fading = new TestTransition('opacity');
        const fold = foldOf(1, fading);
        await goTo(2);

        fading.at(0.9);
        fold.at(0.5);
        frame();

        expect(page.y()).toBe(150);
      });

      it('glides along the tab growing back into the card going back', async () => {
        await goTo(2);
        page.scroll(300);
        const fold = foldOf(1);
        await press(tabs()[0]);

        fold.at(0.25);
        frame();

        expect(page.y()).toBe(225);
      });

      it('keeps the steps it goes back from on screen until the page is at its top', async () => {
        await goTo(2);
        page.scroll(300);
        motion.start();
        const fold = foldOf(1);
        await press(tabs()[0]);

        await motion.end();

        expect(steps()).toHaveLength(2);

        fold.finish();
        frame();
        await motion.end();

        expect(steps()).toHaveLength(1);
      });

      it('stops the glide of the last change when the stack goes', async () => {
        page.scroll(300);
        foldOf(1);
        await goTo(2);
        const back = foldOf(1);
        await press(tabs()[0]);

        fixture.destroy();
        back.at(0.5);
        frame();

        expect(page.y()).toBe(300);
      });

      it('follows the new motion alone when the step changes again while the page glides', async () => {
        page.scroll(300);
        foldOf(1);
        await goTo(2);
        frame();
        // Going back halfway: the browser turns the fold round as a new, shorter transition.
        const back = foldOf(1);
        await press(tabs()[0]);
        const scrolls = page.scrolls();

        back.at(0.5);
        frame();

        expect(page.scrolls() - scrolls).toBe(1);
        expect(page.y()).toBe(150);
      });

      it('stops gliding when the stack goes', async () => {
        page.scroll(300);
        const fold = foldOf(1);
        await goTo(2);
        fold.at(0.5);
        frame();

        fixture.destroy();
        fold.at(0.75);
        frame();

        expect(page.y()).toBe(150);
      });
    });
  });

  describe('a measure of the steps as they will be once still', () => {
    let holds: Hold[];

    beforeEach(() => {
      holds = [];
      HTMLElement.prototype.animate = function (this: HTMLElement, keyframes) {
        const hold: Hold = { element: this, keyframes: keyframes as Keyframe[], cancelled: false };
        holds.push(hold);
        return new HeldAnimation(hold);
      };
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    });

    function stack(): StepStack {
      return fixture.debugElement.query(By.directive(StepStack)).componentInstance as StepStack;
    }

    function moving(transitions: ReadonlyMap<Element | undefined | null, Animation[]>): void {
      vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
        return transitions.get(this) ?? [];
      });
    }

    function heldWhile(): Map<Element, Keyframe[]> {
      return stack().still(
        cards()[0] ?? element(),
        () =>
          new Map(
            holds
              .filter(({ cancelled }) => !cancelled)
              .map(({ element, keyframes }) => [element, keyframes]),
          ),
      );
    }

    it('holds every step and its body where their transitions end while the measure reads, then lets them go', async () => {
      motion.start();
      await goTo(3);
      const [first, , card] = steps();
      if (!first || !card) throw new Error('No steps');
      moving(
        new Map([
          [
            first,
            [
              new TestTransition('padding-top', { paddingTop: '74px' }),
              new TestTransition('margin-bottom', { marginBottom: '-24px' }),
            ],
          ],
          [card, [new TestTransition('padding-top', { paddingTop: '55px' })]],
        ]),
      );

      const held = heldWhile();

      expect([...held.keys()]).toEqual([first, card]);
      for (const keyframes of [held.get(first), held.get(card)]) {
        expect(keyframes?.map(({ offset }) => offset)).toEqual([0, 1]);
      }
      expect(held.get(first)?.[0]).toMatchObject({ paddingTop: '74px', marginBottom: '-24px' });
      expect(held.get(first)?.[1]).toMatchObject({ paddingTop: '74px', marginBottom: '-24px' });
      expect(held.get(card)?.[1]).toMatchObject({ paddingTop: '55px' });
      expect(holds.every(({ cancelled }) => cancelled)).toBe(true);
    });

    it('holds the body of the card as tall as what it holds, and that of a tab at none, wherever their folds say they end', async () => {
      motion.start();
      await goTo(2);
      const [tabBody, cardBody] = steps().map((step) => step.querySelector('.body'));
      if (!tabBody || !cardBody) throw new Error('No bodies');
      const content = cardBody.querySelector('.content');
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        return { height: this === content ? 344.59375 : 0 } as DOMRect;
      });
      const folds = (end: string): TestTransition[] => [
        new TestTransition('grid-template-rows', { gridTemplateRows: end }),
      ];
      moving(
        new Map([
          [tabBody, folds('0px')],
          [cardBody, folds('143.5px')],
        ]),
      );

      const held = heldWhile();

      expect(held.get(tabBody)?.[0]).toMatchObject({ height: '0px' });
      expect(held.get(cardBody)?.[0]).toMatchObject({ height: '344.59375px' });
      expect(held.get(cardBody)?.[1]).toMatchObject({ height: '344.59375px' });
    });

    it('holds a body also where, as WebKit does, the browser tells of no motion inside a step it has just been told to hold', async () => {
      motion.start();
      await goTo(2);
      const [, card] = steps();
      const body = card?.querySelector('.body');
      if (!card || !body) throw new Error('No card');
      const transitions = new Map<Element, Animation[]>([
        [card, [new TestTransition('padding-top', { paddingTop: '55px' })]],
        [body, [new TestTransition('grid-template-rows')]],
      ]);
      vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
        const inHeld = holds.some(
          ({ element, cancelled }) => !cancelled && element !== this && element.contains(this),
        );
        return inHeld ? [] : (transitions.get(this) ?? []);
      });

      expect([...heldWhile().keys()]).toEqual([card, body]);
    });

    it('holds nothing that is not a transition of a step or of its body', async () => {
      motion.start();
      await goTo(3);
      moving(
        new Map<Element | undefined, Animation[]>([
          [cards()[0]?.querySelector('p') ?? undefined, [new TestTransition('padding-top')]],
          [steps()[0], [new RunningAnimation(new Promise(() => undefined))]],
        ]),
      );

      expect(heldWhile().size).toBe(0);
    });

    it('measures what is not in the card as it is drawn, holding nothing: what a step folding into its tab or leaving holds will not be there once still', async () => {
      motion.start();
      await goTo(2);
      const [tab, card] = steps();
      if (!tab || !card) throw new Error('No steps');
      moving(
        new Map([
          [tab, [new TestTransition('padding-top', { paddingTop: '74px' })]],
          [card, [new TestTransition('padding-top', { paddingTop: '55px' })]],
        ]),
      );

      expect(stack().still(tab, () => holds.length)).toBe(0);
    });

    it('puts the page back where it was scrolled to, when the held stack was shorter than the page under its scroll', async () => {
      motion.start();
      await goTo(2);
      const [tab, card] = steps();
      if (!tab || !card) throw new Error('No steps');
      moving(new Map([[tab, [new TestTransition('padding-top', { paddingTop: '74px' })]]]));
      const page = installScrollingPage(80);
      onTestFinished(removeScrollingPage);

      stack().still(card, () => {
        page.scroll(20);
      });

      expect(page.y()).toBe(80);
    });

    it('reads what the measure reads, and lets the steps go also when it fails', async () => {
      motion.start();
      await goTo(3);
      moving(new Map([[cards()[0], [new TestTransition('padding-top')]]]));

      const [card] = cards();
      if (!card) throw new Error('No card');

      expect(stack().still(card, () => 'read')).toBe('read');
      expect(() =>
        stack().still(card, () => {
          throw new Error('failed');
        }),
      ).toThrow('failed');
      expect(holds).toHaveLength(2);
      expect(holds.every(({ cancelled }) => cancelled)).toBe(true);
    });
  });

  describe('the card it draws', () => {
    it('is its current step’s, also while the step changes', async () => {
      const stack = element().querySelector<HTMLElement>('app-step-stack');

      expect(stack && cardOf(stack)).toBe(steps()[0]);

      motion.start();
      await goTo(2);

      expect(stack && cardOf(stack)).toBe(steps()[1]);
    });

    it('is its own for anything else', () => {
      const other = document.createElement('article');
      other.append(Object.assign(document.createElement('div'), { className: 'card' }));

      expect(cardOf(other)).toBe(other);
    });
  });
});

describe('StepStack, measured while a box glides in its card', () => {
  let clock: MotionClock;

  beforeEach(() => {
    installTestScreen();
    clock = installMotionClock();
    installHeights();
  });

  afterEach(() => {
    clock.uninstall();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'ResizeObserver');
    Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  it('holds the body of the card as tall as what it holds will be once the box is still', async () => {
    const drawing = installResizeObserver();
    await TestBed.inject(Glides).load();
    const fixture = TestBed.createComponent(GlidingHost);
    await fixture.whenStable();
    drawing.draw();
    await fixture.whenStable();
    const list = fixture.debugElement.query(By.directive(GrowingList))
      .componentInstance as GrowingList;
    list.open.set(true);
    await fixture.whenStable();
    drawing.draw();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const body = host.querySelector('.card .body');
    const content = body?.querySelector('.content');
    vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
      return this === body ? [new TestTransition('grid-template-rows')] : [];
    });
    const holds: Hold[] = [];
    HTMLElement.prototype.animate = function (this: HTMLElement, keyframes) {
      const hold: Hold = { element: this, keyframes: keyframes as Keyframe[], cancelled: false };
      holds.push(hold);
      return new HeldAnimation(hold);
    };
    const stack = fixture.debugElement.query(By.directive(StepStack))
      .componentInstance as StepStack;
    expect(content?.getBoundingClientRect().height).toBe(344);

    stack.still(content ?? host, () => undefined);

    expect(holds.map(({ element, keyframes }) => [element, keyframes[0]?.['height']])).toEqual([
      [body, '455px'],
    ]);
  });
});
