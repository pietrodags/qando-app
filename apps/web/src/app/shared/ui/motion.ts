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
const GLIDE_WRITES = ['position', 'height', 'overflow-y'];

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
  /** The curve every motion follows. */
  readonly curve = signal<MotionCurve>('subtle');
  private engine: Engine | null = null;
  /** The parts on the page that may take each other's place (`Swap`). */
  private readonly parts = new Set<HTMLElement>();
  /** Every box gliding, by its element. */
  private readonly glides = new Map<HTMLElement, Glide>();

  /** Loads the engine that plays the motion; until then nothing moves. */
  async load(): Promise<void> {
    const { gsap } = await import('gsap');
    this.engine = gsap;
  }

  /**
   * A paused unfolding of `block`, which is on the page, from nothing (`FOLDED`) to its own
   * height, opacity and room: `null` while nothing moves. Played forward it unfolds the block and
   * gives it its own styles back at the end; played backwards it folds it.
   */
  unfolding(
    block: HTMLElement,
    ends: { readonly unfolded: () => void; readonly folded: () => void },
  ): Tween | null {
    const engine = this.playing();
    if (engine === null) return null;
    const own = getComputedStyle(block);
    return engine.fromTo(
      block,
      { ...FOLDED, overflowY: 'clip' },
      {
        height: 'auto',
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
  }

  /**
   * How much taller `element` will be once every box gliding inside it is still: negative when it
   * will be shorter, 0 when nothing glides in it.
   */
  growth(element: Element): number {
    let growth = 0;
    for (const [box, { coming }] of this.glides) {
      if (element.contains(box)) growth += coming.offsetHeight - box.offsetHeight;
    }
    return growth;
  }

  /** `part`, on the page, may take another's place (`Swap`): the returned function ends it. */
  present(part: HTMLElement): () => void {
    this.parts.add(part);
    return () => {
      this.parts.delete(part);
    };
  }

  /**
   * `going`, a part that left (`Swap`), gives way to the part that came in its box, if one did:
   * it stays where it was, out of reach, fading out over the part that came, which fades in, and
   * the box glides from the height it had to the new part's, following it as it changes. `gone`
   * takes it off the page: once it has faded, at once when nothing came or nothing moves.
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
    const from = before === undefined ? going.offsetHeight : box.offsetHeight;
    // Written as they are, not rounded: the box glides on from the fraction of a pixel it was at.
    Object.assign(box.style, {
      position: 'relative',
      height: `${String(from)}px`,
      overflowY: 'clip',
    });
    Object.assign(going.style, { position: 'absolute', top: '0px', left: '0px', right: '0px' });
    going.inert = true;
    going.setAttribute('aria-hidden', 'true');

    let left = false;
    const leave = (): void => {
      if (left) return;
      left = true;
      fadeOut.kill();
      gone();
    };
    // At the pace of a whole fade, from as far as it had faded in.
    const seen = going.style.opacity === '' ? 1 : Number(going.style.opacity);
    const fadeOut = engine.to(going, {
      opacity: 0,
      duration: FADE_SECONDS * seen,
      ease: 'none',
      onComplete: leave,
    });
    // Unseen at once, not on the engine's next frame: the page is never drawn with it seen.
    const fadeIn = engine.fromTo(
      coming,
      { opacity: 0 },
      { opacity: 1, duration: FADE_SECONDS, ease: 'none', clearProps: 'opacity', lazy: false },
    );
    const progress = { done: 0 };
    const glide = engine.to(progress, {
      done: 1,
      duration: MOTION_SECONDS,
      ease: EASES[this.curve()],
      onUpdate: () => {
        box.style.height = `${String(from + (coming.offsetHeight - from) * progress.done)}px`;
      },
      onComplete: () => {
        for (const written of GLIDE_WRITES) box.style.removeProperty(written);
        this.glides.delete(box);
      },
    });
    this.glides.set(box, { coming, glide, fadeIn, finish: leave });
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
  private tween: Tween | null = null;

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
      this.tween?.kill();
    });
  }

  private open(first: boolean): void {
    if (this.view !== null) {
      // Folding: it turns round.
      this.tween?.play();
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
          this.tween = this.unfolding(view);
          this.tween?.play();
        },
      },
      { injector: this.injector },
    );
  }

  private close(): void {
    const view = this.view;
    if (view === null) return;
    // Unfolded and still, it folds from its height as it is now.
    this.tween ??= this.unfolding(view)?.progress(1, true) ?? null;
    if (this.tween === null) this.remove();
    else this.tween.reverse();
  }

  private unfolding(view: EmbeddedViewRef<unknown>): Tween | null {
    return this.motion.unfolding(view.rootNodes[0] as HTMLElement, {
      unfolded: () => {
        this.tween = null;
      },
      folded: () => {
        this.remove();
      },
    });
  }

  private remove(): void {
    this.tween = null;
    this.view = null;
    this.container.clear();
  }
}

/**
 * On each of the parts that take each other's place in one box, the branches of an `@if` and its
 * `@else` that hold nothing else: the part that comes fades in over the part that goes, which
 * fades out where it was, and the box glides from the old part's height to the new one's. A part
 * that goes with none coming, as when what holds the box goes, leaves at once.
 */
@Directive({ selector: '[appSwap]', host: { '(animate.leave)': 'leave($event)' } })
export class Swap {
  private readonly motion = inject(Motion);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    inject(DestroyRef).onDestroy(this.motion.present(this.host));
  }

  protected leave(event: AnimationCallbackEvent): void {
    this.motion.giveWay(this.host, () => {
      event.animationComplete();
    });
  }
}
