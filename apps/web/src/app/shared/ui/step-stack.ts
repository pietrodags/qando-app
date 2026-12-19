import { NgTemplateOutlet } from '@angular/common';
import type { ElementRef } from '@angular/core';
import {
  Component,
  DestroyRef,
  Directive,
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
interface Motion {
  readonly returning: boolean;
  readonly content: boolean;
}

interface Stack {
  readonly current: number;
  readonly motions: ReadonlyMap<number, Motion>;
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

/** A step's own motion: its place's, and its body's as it folds or unfolds. */
function motionsOf(step: HTMLElement): Animation[] {
  return [step, step.querySelector('.body')].flatMap((moving) =>
    moving && 'getAnimations' in moving ? moving.getAnimations() : [],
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

function settled(stack: Stack, n: number, motion: Motion): Stack {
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
   * What `measure` reads with every step laid out where its motion ends (the steps above the card
   * folded into their tabs, the card grown from its tab), then laid out back. What moves inside a
   * step is not the stack's: `Motion.still` lays that out.
   */
  still<T>(measure: () => T): T {
    const held = this.elements()
      .flatMap(({ nativeElement }) => motionsOf(nativeElement))
      .map((animation) => ({ animation, time: animation.currentTime }));
    for (const { animation } of held) {
      const end = animation.effect?.getComputedTiming().endTime;
      if (end !== undefined) animation.currentTime = end;
    }
    try {
      return measure();
    } finally {
      // Back before any microtask or frame: the browser ends a motion, and draws it, only if it is
      // still at its end then.
      for (const { animation, time } of held) animation.currentTime = time;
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

  private settleWhenStill(element: HTMLElement, n: number, motion: Motion): void {
    const waits = [
      ...motionsOf(element).map((animation) => animation.finished),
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
