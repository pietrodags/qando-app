import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  TemplateRef,
  afterRenderEffect,
  computed,
  contentChildren,
  inject,
  input,
  linkedSignal,
  model,
  untracked,
  viewChildren,
} from '@angular/core';
import { Motion } from './motion';
import { type Glide, glideToTop } from './page-glide';

/**
 * The card of the current step, as a CSS selector: what a step holds finds the card it is in
 * with `closest`.
 */
export const STEP_CARD = '.card';

/** What draws the card `element` is: a stack's current step, and anything else itself. */
export function cardOf(element: HTMLElement): HTMLElement {
  if (!element.matches('app-step-stack')) return element;
  return element.querySelector<HTMLElement>(`:scope > ${STEP_CARD}`) ?? element;
}

@Directive({ selector: 'ng-template[appStep]' })
export class Step {
  /** The step's label, already translated (named as the selector, so no alias is needed). */
  readonly appStep = input.required<string>();
  readonly template = inject(TemplateRef);
}

/**
 * A step on its way to its place in the stack (a tab, the card, or off the screen after the card).
 * `returning`: it is becoming the card, from a tab or from fading out. `content`: it was the card
 * when it started moving, so its content stays on screen until it is still.
 */
interface StepMotion {
  readonly returning: boolean;
  readonly content: boolean;
}

interface Stack {
  readonly current: number;
  readonly motions: ReadonlyMap<number, StepMotion>;
}

interface StepView {
  readonly step: Step;
  readonly n: number;
  readonly place: 'tab' | 'card' | 'leaving';
  readonly folded: boolean;
  readonly returning: boolean;
  readonly content: boolean;
  readonly depth: number;
}

interface End {
  readonly element: HTMLElement;
  readonly keyframe: Keyframe;
}

function endOf(element: HTMLElement, ends: Keyframe = {}): End | null {
  const transitions = element
    .getAnimations()
    .filter((animation) => 'transitionProperty' in animation);
  if (transitions.length === 0) return null;
  const keyframe: Keyframe = {};
  for (const { effect } of transitions) {
    Object.assign(keyframe, (effect as KeyframeEffect).getKeyframes().at(-1));
  }
  return { element, keyframe: Object.assign(keyframe, ends) };
}

/**
 * Holds an element at its end by an animation of its own over its transitions, which the caller
 * cancels: a transition moved to its end instead is no longer WebKit's own, and a change of step
 * meanwhile runs a second one beside it.
 */
function hold({ element, keyframe }: End): Animation {
  return element.animate(
    [
      { ...keyframe, offset: 0 },
      { ...keyframe, offset: 1 },
    ],
    {
      duration: 1,
      fill: 'both',
    },
  );
}

function shownOf(stack: Stack): number {
  return Math.max(stack.current, ...stack.motions.keys());
}

/**
 * The stack after a change of step, taken from where it is: every step whose place changes (and
 * every step already moving) gets a new motion, and keeps its element, so a change during a
 * motion turns it towards its new place and never shows two cards.
 */
function moved(stack: Stack, to: number): Stack {
  const from = stack.current;
  const motions = new Map(stack.motions);
  for (let n = 1; n <= shownOf(stack); n++) {
    const before = stack.motions.get(n);
    if (n >= to || n === from || before !== undefined) {
      motions.set(n, { returning: n === to, content: n === from || before?.content === true });
    }
  }
  return { current: to, motions };
}

function settled(stack: Stack, n: number, motion: StepMotion): Stack {
  // A later change gave the step a new motion: that one settles on its own.
  if (stack.motions.get(n) !== motion) return stack;
  const motions = new Map(stack.motions);
  motions.delete(n);
  return { current: stack.current, motions };
}

/**
 * Steps shown as a stack of cards, one component for every page with steps so that their motion
 * cannot drift apart. The motion is CSS transitions between a step's places (a tab, the card, or
 * leaving), timed by the step tokens, which reduced motion sets to zero: everything then settles at
 * once.
 */
@Component({
  selector: 'app-step-stack',
  imports: [NgTemplateOutlet],
  templateUrl: './step-stack.html',
  styleUrl: './step-stack.scss',
})
export class StepStack {
  /** From 1, as the labels do. */
  readonly current = model.required<number>();
  /** The current step cannot be left by its tabs (e.g. while what it holds is being sent). */
  readonly locked = input(false);

  private readonly steps = contentChildren(Step);

  private readonly stack = linkedSignal<number, Stack>({
    source: this.current,
    computation: (to, previous) =>
      previous ? moved(previous.value, to) : { current: to, motions: new Map() },
  });

  protected readonly shown = computed<readonly StepView[]>(() => {
    const stack = this.stack();
    const { current, motions } = stack;
    return this.steps()
      .slice(0, shownOf(stack))
      .map((step, index) => {
        const n = index + 1;
        const motion = motions.get(n);
        const place: StepView['place'] = n < current ? 'tab' : n === current ? 'card' : 'leaving';
        const content = n === current || motion?.content === true;
        return {
          step,
          n,
          place,
          // A step fading out keeps the shape it had: only the card it was has content.
          folded: place === 'tab' || !content,
          returning: motion?.returning === true,
          content,
          depth: current - n,
        };
      });
  });

  private readonly elements = viewChildren<ElementRef<HTMLElement>>('step');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly motion = inject(Motion);
  private glide: Glide | null = null;

  constructor() {
    // Before the steps settle below: the steps that go wait for the glide that starts here.
    let from: number | null = null;
    afterRenderEffect(() => {
      // Only a change of step moves the focus and the page, not a step leaving the screen.
      const to = this.current();
      const left = from;
      from = to;
      // The stack's first render, on whichever step the page opens: the focus and the page stay
      // where the browser put them.
      if (left === null) return;
      untracked(() => {
        this.focusCard();
        // The step whose body folds or unfolds is what changes the page's height.
        this.glideToTop(Math.min(left, to));
      });
    });

    afterRenderEffect(() => {
      const elements = this.elements();
      for (const [n, motion] of this.stack().motions) {
        const element = elements[n - 1]?.nativeElement;
        if (element) this.settleWhenStill(element, n, motion);
      }
    });

    inject(DestroyRef).onDestroy(() => {
      this.glide?.stop();
    });
  }

  /**
   * Moves the focus to the current card, which its label names. The stack does it on a change of
   * step, whose control is gone; a page asks for it after a change inside the card that takes away
   * the control pressed.
   */
  focusCard(): void {
    this.elements()[this.current() - 1]?.nativeElement.focus({ preventScroll: true });
  }

  /**
   * What `measure` reads of `element` in the card with the steps above it folded into their tabs,
   * the card grown from its tab and every box gliding in the stack still, then laid out back, its
   * motion going on untouched and the page scrolled where it was. A step that leaves after the card
   * is still there, at the end of its fade. Of anything outside the card (a step folding into its
   * tab or leaving), what it reads as it is drawn: what it holds will not be there once still.
   */
  still<T>(element: Element, measure: () => T): T {
    if (!cardOf(this.host).contains(element)) return measure();
    // The glides first: the card's body is held as tall as what it holds once they end.
    return this.motion.still(this.host, () => this.heldStill(measure));
  }

  private heldStill<T>(measure: () => T): T {
    const scrolled = window.scrollY;
    const views = this.shown();
    // Every end read before anything is held: WebKit tells of no motion inside an element that has
    // just been given an animation.
    const ends = this.elements().flatMap(({ nativeElement: step }, index) => {
      const body = step.querySelector<HTMLElement>('.body');
      const content = body?.querySelector('.content');
      const height = views[index]?.folded ? 0 : (content?.getBoundingClientRect().height ?? 0);
      return [
        endOf(step),
        // Its height decides, what it holds laid out whole (as it folds), not its rows' end held
        // beside it: WebKit holds no rows by an animation, and Chromium gives that end in the
        // pixels of what the step held as it started, which a column opened since makes taller.
        body && endOf(body, { height: `${String(height)}px` }),
      ];
    });
    const holds = ends.map((end) => end && hold(end));
    try {
      return measure();
    } finally {
      for (const hold of holds) hold?.cancel();
      // The held stack may have been shorter than the page under its scroll, which the browser cut.
      if (window.scrollY < scrolled) window.scrollTo({ top: scrolled, behavior: 'instant' });
    }
  }

  /**
   * The page glides along the fold of step `n`'s body, which the browser turns round, shorter,
   * when the step changes again before it ends.
   */
  private glideToTop(n: number): void {
    this.glide?.stop();
    const body = this.elements()[n - 1]?.nativeElement.querySelector('.body');
    const fold =
      body && 'getAnimations' in body
        ? body
            .getAnimations()
            .find(
              (animation) =>
                'transitionProperty' in animation &&
                animation.transitionProperty === 'grid-template-rows',
            )
        : undefined;
    const glide = glideToTop(fold);
    this.glide = glide;
    void glide?.done.then(() => {
      if (this.glide === glide) this.glide = null;
    });
  }

  private settleWhenStill(element: HTMLElement, n: number, motion: StepMotion): void {
    const running = [element, element.querySelector('.body')].flatMap((moving) =>
      moving && 'getAnimations' in moving ? moving.getAnimations() : [],
    );
    const waits = [
      ...running.map((animation) => animation.finished),
      // The steps that go leave the page only once it has glided to its top: a page shorter under
      // its scroll would be put back by the browser at once, everything on it jumping.
      ...(this.glide ? [this.glide.done] : []),
    ];
    if (waits.length === 0) {
      this.stack.update((stack) => settled(stack, n, motion));
      return;
    }
    // A transition retargeted by a new change is cut short: look again, it may still be moving.
    void Promise.allSettled(waits).then(() => {
      this.settleWhenStill(element, n, motion);
    });
  }
}
