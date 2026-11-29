import {
  type AnimationCallbackEvent,
  DestroyRef,
  Directive,
  ElementRef,
  type EmbeddedViewRef,
  type EnvironmentProviders,
  Injector,
  Service,
  TemplateRef,
  ViewContainerRef,
  afterNextRender,
  effect,
  inject,
  input,
  provideEnvironmentInitializer,
  signal,
  untracked,
} from '@angular/core';
import type { gsap } from 'gsap';

/** GSAP, which plays the motion: loaded after the page first shows, outside the first bundle. */
type Engine = typeof gsap;
type Tween = ReturnType<Engine['to']>;

/**
 * The curves the motion can follow, one for the whole app: smooth (no overshoot), subtle (about
 * 2.5 % past its end before settling) and bouncy (about 7 %).
 */
export type MotionCurve = 'smooth' | 'subtle' | 'bouncy';

export const MOTION_CURVES: readonly MotionCurve[] = ['smooth', 'subtle', 'bouncy'];

/**
 * The motion's tokens, GSAP's: its eases are JavaScript, not CSS. `back.out(s)` passes its end by
 * 4s³ / 27(s + 1)².
 */
const EASES: Readonly<Record<MotionCurve, string>> = {
  smooth: 'power2.out',
  subtle: 'back.out(0.83)',
  bouncy: 'back.out(1.39)',
};
/** How long a block takes to unfold or fold, and a box to glide to another height, in seconds. */
const MOTION_SECONDS = 0.4;
/** How long a part takes to fade in or out when another takes its place, in seconds. */
const FADE_SECONDS = 0.2;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** What a block unfolds from: no height, no room around it, unseen. */
const FOLDED = {
  height: 0,
  opacity: 0,
  marginTop: 0,
  marginBottom: 0,
  paddingTop: 0,
  paddingBottom: 0,
};
/** What the motion writes on a block, taken away once it has unfolded. */
const UNFOLD_WRITES = 'height,opacity,marginTop,marginBottom,paddingTop,paddingBottom,overflowY';
/** What the motion writes on a box while it glides. */
const GLIDE_WRITES = ['position', 'height', 'isolation', 'clip-path'];
/**
 * What a gliding box clips: only what reaches below its bottom edge and the room its card leaves
 * under it (`--glide-overhang`), never above it or at its sides.
 */
const GLIDE_CLIP = 'inset(-100vh -100vw calc(-1 * var(--glide-overhang, 0px)) -100vw)';

/** What a part (`Swap`) marks in its own template. */
interface Marks {
  /** Where its foot starts (`SwapFoot`). */
  foot: HTMLElement | null;
  /** What changes by cut (`SwapCut`). */
  readonly cuts: HTMLElement[];
}

/**
 * An unfolding of a block (`Motion.unfolding`), played either way: a change of way while it moves
 * turns it round from where it is.
 */
export interface Unfolding {
  /** Unfolds the block to its own height, opacity and room, and gives it its own styles back. */
  unfold(): void;
  /** Folds the block to nothing. */
  fold(): void;
  /** Stops it where it is. */
  stop(): void;
}

/** How tall `element` is drawn, to the fraction of a pixel, as a box glides (`offsetHeight` rounds). */
function heightOf(element: HTMLElement): number {
  return element.getBoundingClientRect().height;
}

/** A box gliding from the height of the part that went to that of the part that came. */
interface Glide {
  readonly coming: HTMLElement;
  readonly glide: Tween;
  readonly fadeIn: Tween;
  /** Takes the part that went away at once, if it is still fading out. */
  readonly finish: () => void;
}

/**
 * The app's motion, one for every piece that moves with it (`Unfold`, `Swap`): the curve it
 * follows, and the engine that plays it, loaded once the page has first shown (`load`). Until it
 * has loaded, and with reduced motion, nothing moves: what comes or goes does so at once. What
 * measures the page while a box glides asks how much taller what holds it will be once still
 * (`growth`).
 */
@Service()
export class Motion {
  /** The curve every motion follows: smooth unless another is chosen. */
  readonly curve = signal<MotionCurve>('smooth');
  private engine: Engine | null = null;
  /** The parts on the page that may take each other's place (`Swap`). */
  private readonly parts = new Set<HTMLElement>();
  /** What each part marks in itself, kept after it has left the page's parts. */
  private readonly marks = new WeakMap<HTMLElement, Marks>();
  /** Every box gliding, by its element. */
  private readonly glides = new Map<HTMLElement, Glide>();

  /** Loads the engine that plays the motion; until then nothing moves. */
  async load(): Promise<void> {
    const { gsap } = await import('gsap');
    this.engine = gsap;
  }

  /**
   * An unfolding of `block`, which is on the page with its content drawn, between nothing
   * (`FOLDED`) and its own height, opacity and room as they are now: `null` while nothing moves.
   * It starts `from` one end, written on the block at once; `ends` are told when it reaches one.
   */
  unfolding(
    block: HTMLElement,
    from: 'folded' | 'unfolded',
    ends: { readonly unfolded: () => void; readonly folded: () => void },
  ): Unfolding | null {
    const engine = this.playing();
    if (engine === null) return null;
    // Read before the tween writes `FOLDED`: its height with its padding, as every box is
    // measured, and the room its styles give it.
    const own = getComputedStyle(block);
    const tween = engine.fromTo(
      block,
      { ...FOLDED, overflowY: 'clip' },
      {
        height: own.height,
        opacity: 1,
        marginTop: own.marginTop,
        marginBottom: own.marginBottom,
        paddingTop: own.paddingTop,
        paddingBottom: own.paddingBottom,
        overflowY: 'clip',
        duration: MOTION_SECONDS,
        ease: EASES[this.curve()],
        paused: true,
        clearProps: UNFOLD_WRITES,
        onComplete: ends.unfolded,
        onReverseComplete: ends.folded,
      },
    );
    // At its end without telling it: the block is as it is now.
    if (from === 'unfolded') tween.progress(1, true);
    return {
      unfold: () => {
        tween.play();
      },
      fold: () => {
        tween.reverse();
      },
      stop: () => {
        tween.kill();
      },
    };
  }

  /**
   * How much taller `element` will be once every box gliding inside it is still: negative when it
   * will be shorter, 0 when nothing glides in it.
   */
  growth(element: Element): number {
    let growth = 0;
    for (const [box, { coming }] of this.glides) {
      if (element.contains(box)) growth += heightOf(coming) - heightOf(box);
    }
    return growth;
  }

  /**
   * `part`, on the page, may take another's place (`Swap`); `marks` tells where its foot starts
   * and what in it changes by cut, as they are when it does. The returned function ends it.
   */
  present(part: HTMLElement, marks: Marks): () => void {
    this.parts.add(part);
    this.marks.set(part, marks);
    return () => {
      this.parts.delete(part);
    };
  }

  /**
   * `going`, a part that left (`Swap`), gives way to the part that came in its box, if one did:
   * it stays where it was, out of reach and under the part that came, which fades in over it;
   * then it fades out under it. What they mark to change by cut (`SwapCut`) does so at once,
   * whole in the part that came and gone from the other. The box glides from the height it had to the new part's,
   * following it as it changes, its bottom edge carrying each part's foot (`SwapFoot`); what
   * reaches below it is clipped (`GLIDE_CLIP`). `gone` takes the part off the page: once it has
   * faded, at once when nothing came or nothing moves.
   */
  giveWay(going: HTMLElement, gone: () => void): void {
    const box = going.parentElement;
    const coming = [...this.parts].find((part) => part !== going && part.parentElement === box);
    const engine = this.playing();
    if (box === null || coming === undefined || engine === null) {
      gone();
      return;
    }
    // Parts changing again while the box glides: it glides on from where it is.
    const before = this.glides.get(box);
    before?.finish();
    before?.glide.kill();
    before?.fadeIn.kill();
    const from = heightOf(before === undefined ? going : box);
    // A stacking context of its own, for the part that goes to be under the one that comes.
    Object.assign(box.style, { position: 'relative', isolation: 'isolate', clipPath: GLIDE_CLIP });
    Object.assign(going.style, {
      position: 'absolute',
      top: '0px',
      left: '0px',
      right: '0px',
      zIndex: '-1',
    });
    going.inert = true;
    going.setAttribute('aria-hidden', 'true');
    for (const cut of this.marked(going).cuts) cut.style.visibility = 'hidden';
    // Each of their elements on its own, for what changes by cut to be whole at once.
    const goingFades = this.fading(going);
    const comingFades = this.fading(coming);

    let left = false;
    const leave = (): void => {
      if (left) return;
      left = true;
      fadeOut.kill();
      gone();
    };
    // Once the part that comes has faded in over it, at the pace of a whole fade, from as far as
    // it had faded in.
    const opacity = goingFades[0]?.style.opacity ?? '';
    const seen = opacity === '' ? 1 : Number(opacity);
    const fadeOut = engine.to(goingFades, {
      opacity: 0,
      delay: FADE_SECONDS,
      duration: FADE_SECONDS * seen,
      ease: 'none',
      onComplete: leave,
    });
    // Unseen at once, not on the engine's next frame: the page is never drawn with it seen.
    const fadeIn = engine.fromTo(
      comingFades,
      { opacity: 0 },
      { opacity: 1, duration: FADE_SECONDS, ease: 'none', clearProps: 'opacity', lazy: false },
    );
    const feet = [going, coming].map((part) => ({ part, foot: this.foot(part) }));
    const progress = { done: 0 };
    // Written as they are, not rounded: the box glides on from the fraction of a pixel it was at.
    const follow = (): void => {
      const height = from + (heightOf(coming) - from) * progress.done;
      box.style.height = `${String(height)}px`;
      for (const { part, foot } of feet) {
        const by = `0px ${String(height - heightOf(part))}px`;
        for (const element of foot) element.style.translate = by;
      }
    };
    // At once, not on the engine's next frame: the page is never drawn with the box's foot apart.
    follow();
    const glide = engine.to(progress, {
      done: 1,
      duration: MOTION_SECONDS,
      ease: EASES[this.curve()],
      onUpdate: follow,
      onComplete: () => {
        for (const written of GLIDE_WRITES) box.style.removeProperty(written);
        for (const element of this.foot(coming)) element.style.removeProperty('translate');
        this.glides.delete(box);
      },
    });
    this.glides.set(box, { coming, glide, fadeIn, finish: leave });
  }

  /** What `part` marks in itself (`Swap`): nothing when it is no part. */
  private marked(part: HTMLElement): Marks {
    return this.marks.get(part) ?? { foot: null, cuts: [] };
  }

  /** The elements of `part` that fade as it comes or goes: all but those that change by cut. */
  private fading(part: HTMLElement): HTMLElement[] {
    const { cuts } = this.marked(part);
    return [...part.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && !cuts.includes(child),
    );
  }

  /** The foot of `part` (`SwapFoot`): the element that starts it and those after it in the part. */
  private foot(part: HTMLElement): HTMLElement[] {
    const foot: HTMLElement[] = [];
    let element: Element | null = this.marked(part).foot;
    while (element instanceof HTMLElement) {
      foot.push(element);
      element = element.nextElementSibling;
    }
    return foot;
  }

  /** The engine, when it has loaded and motion is not reduced. */
  private playing(): Engine | null {
    if (this.engine === null) return null;
    return window.matchMedia(REDUCED_MOTION_QUERY).matches ? null : this.engine;
  }
}

/**
 * Sets the app moving: its motion's engine loads once the page has first shown (`Motion.load`),
 * so that it never delays it. If it cannot load, the app goes on without moving.
 */
export function provideMotion(): EnvironmentProviders {
  return provideEnvironmentInitializer(() => {
    const motion = inject(Motion);
    afterNextRender(() => {
      motion.load().catch(() => {
        // Nothing moves: what comes or goes does so at once.
      });
    });
  });
}

/**
 * `*appUnfold="open"` on an element, in place of `@if (open)`: the element is on the page while
 * `open` is true, unfolding as it comes (from no height to its own, fading in) and folding before
 * it goes, while what is under it follows. A change while it moves turns it round from where it
 * is: the same element stays on the page until it has folded. Shown at once when the page first
 * draws it.
 */
@Directive({ selector: '[appUnfold]' })
export class Unfold {
  readonly appUnfold = input.required<boolean>();

  private readonly template = inject<TemplateRef<unknown>>(TemplateRef);
  private readonly container = inject(ViewContainerRef);
  private readonly motion = inject(Motion);
  private readonly injector = inject(Injector);
  private view: EmbeddedViewRef<unknown> | null = null;
  /** The unfolding or folding under way, if any. */
  private moving: Unfolding | null = null;

  constructor() {
    let first = true;
    effect(() => {
      const open = this.appUnfold();
      untracked(() => {
        if (open) this.open(first);
        else this.close();
      });
      first = false;
    });
    inject(DestroyRef).onDestroy(() => {
      this.moving?.stop();
    });
  }

  private open(first: boolean): void {
    if (this.view !== null) {
      // Folding: it turns round.
      this.moving?.unfold();
      return;
    }
    const view = this.container.createEmbeddedView(this.template);
    this.view = view;
    if (first) return;
    // Measured once its content is drawn, before the page is painted.
    afterNextRender(
      {
        write: () => {
          if (this.view !== view) return;
          this.moving = this.unfolding(view, 'folded');
          this.moving?.unfold();
        },
      },
      { injector: this.injector },
    );
  }

  private close(): void {
    const view = this.view;
    if (view === null) return;
    // Unfolded and still, it folds from its height as it is now.
    this.moving ??= this.unfolding(view, 'unfolded');
    if (this.moving === null) this.remove();
    else this.moving.fold();
  }

  private unfolding(view: EmbeddedViewRef<unknown>, from: 'folded' | 'unfolded'): Unfolding | null {
    return this.motion.unfolding(view.rootNodes[0] as HTMLElement, from, {
      unfolded: () => {
        this.moving = null;
      },
      folded: () => {
        this.remove();
      },
    });
  }

  private remove(): void {
    this.moving = null;
    this.view = null;
    this.container.clear();
  }
}

/**
 * On each of the parts that take each other's place in one box, the branches of an `@if` and its
 * `@else` that hold nothing else: the part that comes fades in over the part that goes, which
 * stays whole under it and then fades out where it was, but for what they mark to change by cut
 * (`SwapCut`); the box glides from the old part's height to the new one's, carrying each part's
 * foot (`SwapFoot`) with its bottom edge. A part that goes with none coming, as when what holds
 * the box goes, leaves at once.
 */
@Directive({ selector: '[appSwap]', host: { '(animate.leave)': 'leave($event)' } })
export class Swap {
  private readonly motion = inject(Motion);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly marks: Marks = { foot: null, cuts: [] };

  constructor() {
    inject(DestroyRef).onDestroy(this.motion.present(this.host, this.marks));
  }

  /** `element`, in the part, starts its foot (`SwapFoot`). */
  markFoot(element: HTMLElement): void {
    this.marks.foot = element;
  }

  /** `element`, in the part, changes by cut (`SwapCut`). */
  markCut(element: HTMLElement): void {
    this.marks.cuts.push(element);
  }

  protected leave(event: AnimationCallbackEvent): void {
    this.motion.giveWay(this.host, () => {
      event.animationComplete();
    });
  }
}

/**
 * On the element that starts the foot of a part (`Swap`), in the part's own template: it and
 * what follows it in the part, a step's arrows and what is under them, travel with the bottom
 * edge of the box while it glides, so that they end the card all along.
 */
@Directive({ selector: '[appSwapFoot]' })
export class SwapFoot {
  constructor() {
    inject(Swap).markFoot(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  }
}

/**
 * On an element of a part (`Swap`) that changes by cut, one of the part's own in its template (a
 * step's question): whole at once in the part that comes, gone at once from the part that goes,
 * while the rest fades.
 */
@Directive({ selector: '[appSwapCut]' })
export class SwapCut {
  constructor() {
    inject(Swap).markCut(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  }
}
