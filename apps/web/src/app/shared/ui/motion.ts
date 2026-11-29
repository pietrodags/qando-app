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
  afterEveryRender,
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
const GLIDE_WRITES = ['height', 'clip-path'];
/** What the motion writes on the box two parts share while one fades in over the other. */
const CROSSFADE_WRITES = ['position', 'isolation'];
/**
 * What a gliding box clips: only what reaches below its bottom edge and the room its card leaves
 * under it (`--glide-overhang`), never above it or at its sides. That room is for the shadows of
 * the parts' feet (`SwapFoot`): the rest of each part ends at the edge.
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

/** What of `part` is not its `foot`: its children that neither are in the foot nor hold some of it. */
function restOf(part: HTMLElement, foot: readonly HTMLElement[]): HTMLElement[] {
  return [...part.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && !foot.some((element) => child.contains(element)),
  );
}

/** How tall `element` is drawn, to the fraction of a pixel, as a box glides (`offsetHeight` rounds). */
function heightOf(element: HTMLElement): number {
  return element.getBoundingClientRect().height;
}

/** A box gliding from the height it had to that of what fills it. */
interface Glide {
  /** What fills the box: the part that came, or the part around the parts that changed. */
  readonly fills: HTMLElement;
  /** The parts whose foot (`SwapFoot`) the box's bottom edge carries. */
  readonly feet: readonly HTMLElement[];
  readonly glide: Tween;
  /** Draws the box and its feet as the glide is now, from what fills the box as it is now. */
  readonly follow: () => void;
  /** What of those parts is not their foot, cut off at the box's bottom edge while it glides. */
  readonly cut: ReadonlySet<HTMLElement>;
}

/** A part fading in over the one whose place it takes, in the box they share. */
interface Crossfade {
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
  /** Every box where a part fades in over another, by its element. */
  private readonly crossfades = new Map<HTMLElement, Crossfade>();
  /** How tall each part on the page was last drawn, as the browser tells it. */
  private readonly drawn = new WeakMap<Element, number>();
  private readonly sizes =
    'ResizeObserver' in window
      ? new ResizeObserver((entries) => {
          for (const { target, borderBoxSize } of entries) {
            const size = borderBoxSize[0];
            if (size !== undefined) this.drawn.set(target, size.blockSize);
          }
        })
      : null;

  constructor() {
    // A render while a box glides may change what fills it (the room on the screen, given at
    // once): the box and its feet follow it before the page is shown, not on the engine's next
    // frame. Last in the render, once the parts that left in it have given way: a box that a part
    // of this render glides again glides on from where it was shown, not from where it follows.
    afterEveryRender({
      read: () => {
        for (const { follow } of this.glides.values()) follow();
      },
    });
  }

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
    for (const [box, { fills }] of this.glides) {
      if (element.contains(box)) growth += heightOf(fills) - heightOf(box);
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
    // For the box around it to glide from how tall it was seen when parts inside it change.
    this.sizes?.observe(part);
    return () => {
      this.parts.delete(part);
      this.sizes?.unobserve(part);
    };
  }

  /**
   * `going`, a part that left (`Swap`), gives way to the part that came in its box, if one did:
   * it stays where it was, out of reach and under the part that came, which fades in over it;
   * then it fades out under it. What they mark to change by cut (`SwapCut`) does so at once,
   * whole in the part that came and gone from the other. The box glides from the height it had to
   * the new part's, following it as it changes, its bottom edge carrying each part's foot
   * (`SwapFoot`); below it only the feet show, what reaches further down clipped (`GLIDE_CLIP`),
   * the rest of the parts ending at the edge. Parts inside another part (a column of the summary,
   * its boxes or its hours) glide the box of the part around them instead, from how tall it was
   * last drawn, carrying its foot: the card glides once as a whole, also when several of them
   * change at once. `gone` takes the part off the page: once it has faded, at
   * once when nothing came or nothing moves.
   */
  giveWay(going: HTMLElement, gone: () => void): void {
    const box = going.parentElement;
    const coming = [...this.parts].find((part) => part !== going && part.parentElement === box);
    const engine = this.playing();
    if (box === null || coming === undefined || engine === null) {
      gone();
      return;
    }
    this.crossfade(engine, box, { going, coming }, gone);
    // Measured with the part that goes out of the flow: what fills the box is as it will be.
    const around = this.around(box);
    if (around === null) {
      this.glide(engine, box, { fills: coming, feet: [going, coming], from: heightOf(going) });
    } else if (around.parentElement !== null) {
      const from = this.drawn.get(around) ?? heightOf(around);
      this.glide(engine, around.parentElement, { fills: around, feet: [around], from });
    }
  }

  /**
   * In `box`, the part that comes fades in over the one that goes, which stays where it was, out
   * of reach, and then fades out under it; `gone` takes it off the page once it has faded. A
   * crossfade under way in the box ends at once.
   */
  private crossfade(
    engine: Engine,
    box: HTMLElement,
    { going, coming }: { readonly going: HTMLElement; readonly coming: HTMLElement },
    gone: () => void,
  ): void {
    const before = this.crossfades.get(box);
    before?.finish();
    before?.fadeIn.kill();
    // A stacking context of its own, for the part that goes to be under the one that comes.
    Object.assign(box.style, { position: 'relative', isolation: 'isolate' });
    Object.assign(going.style, { position: 'absolute', left: '0px', right: '0px', zIndex: '-1' });
    // Where it was, under what is over it in the box (a column's header): where the part that
    // comes is once it is the only one in the flow, to the fraction of a pixel.
    const top =
      coming.getBoundingClientRect().top -
      (parseFloat(getComputedStyle(coming).marginTop) || 0) -
      box.getBoundingClientRect().top -
      box.clientTop;
    going.style.top = `${String(top)}px`;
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
      if (this.crossfades.get(box) === crossfade) {
        this.crossfades.delete(box);
        for (const written of CROSSFADE_WRITES) box.style.removeProperty(written);
      }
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
    const crossfade: Crossfade = { fadeIn, finish: leave };
    this.crossfades.set(box, crossfade);
  }

  /**
   * `box` glides from `from` to the height of what `fills` it, following it as it changes, its
   * bottom edge carrying the foot of each part in `feet`, and of those it carried already if it
   * was gliding: then it glides on from where it is.
   */
  private glide(
    engine: Engine,
    box: HTMLElement,
    {
      fills,
      feet,
      from,
    }: {
      readonly fills: HTMLElement;
      readonly feet: readonly HTMLElement[];
      readonly from: number;
    },
  ): void {
    const before = this.glides.get(box);
    before?.glide.kill();
    const start = before === undefined ? from : heightOf(box);
    box.style.clipPath = GLIDE_CLIP;
    const carried = [...new Set([...(before?.feet ?? []), ...feet])];
    const footOf = carried.map((part) => {
      const foot = this.foot(part);
      return { part, foot, rest: restOf(part, foot) };
    });
    const cut = new Set(before?.cut);
    const progress = { done: 0 };
    // Written as they are, not rounded: the box glides on from the fraction of a pixel it was at.
    // Everything read before anything is written, for the page to be laid out once.
    const follow = (): void => {
      const height = start + (heightOf(fills) - start) * progress.done;
      const edge = box.getBoundingClientRect().top + height;
      const drawn = footOf.map(({ part, foot, rest }) => ({
        foot,
        by: `0px ${String(height - heightOf(part))}px`,
        rest: rest.map((element) => ({
          element,
          below: element.getBoundingClientRect().bottom - edge,
        })),
      }));
      box.style.height = `${String(height)}px`;
      for (const { foot, by, rest } of drawn) {
        for (const element of foot) element.style.translate = by;
        // Below the bottom edge only the feet show, down to the room the card leaves for their
        // shadows: the rest of the part ends at the edge.
        for (const { element, below } of rest) {
          element.style.clipPath = `inset(-100vh -100vw ${String(below)}px -100vw)`;
          cut.add(element);
        }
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
        for (const { foot } of footOf) {
          for (const element of foot) element.style.removeProperty('translate');
        }
        for (const element of cut) element.style.removeProperty('clip-path');
        this.glides.delete(box);
      },
    });
    this.glides.set(box, { fills, feet: carried, glide, follow, cut });
  }

  /** The outermost part that holds `box`, if a part does: `box` itself when it is one. */
  private around(box: HTMLElement): HTMLElement | null {
    let around: HTMLElement | null = null;
    for (let element: HTMLElement | null = box; element !== null; element = element.parentElement) {
      if (this.parts.has(element)) around = element;
    }
    return around;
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
 * On the element that starts the foot of a part (`Swap`), at the top of the part's own template
 * (a step's row over its arrows): it and what follows it in the part, the step's arrows and what
 * is under them, travel with the bottom edge of the box while it glides, so that they end the
 * card all along, and only they show below that edge.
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
