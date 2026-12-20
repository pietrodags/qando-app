import {
  type AnimationCallbackEvent,
  DestroyRef,
  Directive,
  ElementRef,
  type EnvironmentProviders,
  type OnChanges,
  Injector,
  Service,
  TemplateRef,
  ViewContainerRef,
  afterEveryRender,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  input,
  provideEnvironmentInitializer,
  signal,
  untracked,
} from '@angular/core';
import type { gsap } from 'gsap';
import { onPageInput } from './page-input';

/** GSAP, which plays the motion: loaded after the page first shows, outside the first bundle. */
type Engine = typeof gsap;
type Tween = ReturnType<Engine['to']>;

/**
 * One for the whole app: smooth has no overshoot, subtle goes about 2.5 % past its end before
 * settling, bouncy about 7 %.
 */
export type MotionCurve = 'smooth' | 'subtle' | 'bouncy';

export type GrowCut = 'edge' | 'overhang' | 'none';

export const MOTION_CURVES: readonly MotionCurve[] = ['smooth', 'subtle', 'bouncy'];

/**
 * The motion's tokens, GSAP's: its eases are JavaScript, not CSS. `back.out(s)` passes its end by
 * 4s³ / 27(s + 1)².
 */
export const MOTION_EASES: Readonly<Record<MotionCurve, string>> = {
  smooth: 'power2.out',
  subtle: 'back.out(0.83)',
  bouncy: 'back.out(1.39)',
};
const MOTION_SECONDS = 0.4;
const FADE_SECONDS = 0.2;
const BRIEF_FADE_SECONDS = 0.1;
const REVEAL_ROOM_PX = 10;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const FOLDED = {
  height: 0,
  opacity: 0,
  marginTop: 0,
  marginBottom: 0,
  paddingTop: 0,
  paddingBottom: 0,
  borderTopWidth: 0,
  borderBottomWidth: 0,
};
type Room = {
  readonly [Property in keyof typeof FOLDED]: Property extends 'opacity' ? number : string;
};
const UNFOLD_STEPS = Array.from({ length: 1001 }, (_, step) => step / 1000);
const UNFOLD_WRITES =
  'height,opacity,marginTop,marginBottom,paddingTop,paddingBottom,borderTopWidth,borderBottomWidth,overflowY';
const GLIDE_WRITES = ['height', 'clip-path'];
const CROSSFADE_WRITES = ['position', 'isolation'];
const MOVE_WRITES = ['translate', 'z-index'];
/**
 * What a gliding box clips: only what reaches below its bottom edge and the room its card leaves
 * under it (`--glide-overhang`), never above it or at its sides. That room is for the shadows of
 * the parts' feet (`SwapFoot`): the rest of each part ends at the edge.
 */
const GLIDE_CLIP = 'inset(-100vh -100vw calc(-1 * var(--glide-overhang, 0px)) -100vw)';

interface Marks {
  foot: HTMLElement | null;
  readonly cuts: HTMLElement[];
  readonly brief: () => boolean;
  readonly byCut: () => boolean;
}

/**
 * An unfolding of a block (`Motion.unfolding`), played either way: a change of way while it moves
 * turns it round from where it is.
 */
export interface Unfolding {
  /**
   * Unfolds the block to its own height, opacity and room, and gives it its own styles back. What
   * it holds may have changed since it was measured: then it glides from where it is to its room
   * now, every box gliding in it as it will be once still, and folds by a glide too.
   */
  unfold(): void;
  fold(): void;
  /**
   * Stops it where it is: how far it had unfolded, from 0 to 1, for another to go on from
   * there.
   */
  stop(): number;
}

function restOf(part: HTMLElement, foot: readonly HTMLElement[]): HTMLElement[] {
  return [...part.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && !foot.some((element) => child.contains(element)),
  );
}

/**
 * How tall `element` is laid out, to the fraction of a pixel (`offsetHeight` rounds): its
 * rectangle's is the height it is drawn at, which what it is in may scale (a card of the landing).
 */
function heightOf(element: Element): number {
  // "auto" for what is not laid out, and for what is inline.
  return parseFloat(getComputedStyle(element).height) || 0;
}

/**
 * The room `part` takes in its box, its margins included: a box that a part glides lays its parts
 * out without collapsing their margins through it (a flex column, or `flow-root`).
 */
function roomOf(part: Element, height = heightOf(part)): number {
  const { marginTop, marginBottom } = getComputedStyle(part);
  return height + (parseFloat(marginTop) || 0) + (parseFloat(marginBottom) || 0);
}

function movedOf(element: Element): number {
  let moved = 0;
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const { transform, translate } = getComputedStyle(at);
    if (transform && transform !== 'none') moved += new DOMMatrixReadOnly(transform).m42;
    moved += parseFloat(translate.split(' ')[1] ?? '') || 0;
  }
  return moved;
}

/**
 * What is placed against `card`'s edges (an overlay over it, centring what it holds) keeps where
 * it is and how tall, whatever height the card is given: what the card holds stays where it was.
 */
function pinPlaced(card: HTMLElement): void {
  const { top } = card.getBoundingClientRect();
  for (const element of card.querySelectorAll<HTMLElement>('*')) {
    if (getComputedStyle(element).position !== 'absolute' || placedIn(element) !== card) continue;
    const placed = element.getBoundingClientRect();
    Object.assign(element.style, {
      top: `${String(placed.top - top - card.clientTop)}px`,
      bottom: 'auto',
      height: `${String(placed.height)}px`,
    });
  }
}

function placedIn(element: HTMLElement): Element | null {
  let around = element.parentElement;
  while (around !== null && getComputedStyle(around).position === 'static') {
    around = around.parentElement;
  }
  return around;
}

function scrolledToEnd(): boolean {
  const { scrollHeight } = document.documentElement;
  return window.scrollY + window.innerHeight >= scrollHeight - 1;
}

/**
 * A layout that makes the page shorter cuts its scroll, and a browser may leave it there though the
 * page is as tall as before by the time it is drawn.
 */
function scrollBackTo(top: number): void {
  if (window.scrollY < top) window.scrollTo({ top, behavior: 'instant' });
}

interface Glide {
  readonly fills: HTMLElement;
  /** The parts whose foot (`SwapFoot`) the box's bottom edge carries. */
  readonly feet: readonly HTMLElement[];
  readonly glide: Tween;
  /** Reads where the box is to be drawn; the function it returns draws it there. */
  readonly follow: () => () => void;
  /** What of those parts is not their foot, cut off at the box's bottom edge while it glides. */
  readonly cut: ReadonlySet<HTMLElement>;
}

interface Relayed {
  /**
   * One for both cards of a relay: reads where they are to be drawn, and returns what draws there
   * those of them this relay still draws.
   */
  readonly follow: () => () => void;
  /** How tall its card will be once still: its own height (`null`), or the one it glides to. */
  readonly still: number | null;
}

interface Crossfade {
  readonly fadeIn: Tween;
  readonly finish: () => void;
}

/**
 * Until its engine has loaded, and with reduced motion, nothing moves: what comes or goes does so
 * at once.
 */
@Service()
export class Motion {
  readonly curve = signal<MotionCurve>('smooth');
  private engine: Engine | null = null;
  private readonly parts = new Set<HTMLElement>();
  /** What each part marks in itself, kept after it has left the page's parts. */
  private readonly marks = new WeakMap<HTMLElement, Marks>();
  private readonly glides = new Map<HTMLElement, Glide>();
  private follower: Tween | null = null;
  private readonly crossfades = new Map<HTMLElement, Crossfade>();
  private readonly reorders = new Map<HTMLElement, Tween>();
  /** Each card that glides as one with another (`relay`), as the last relay it is in draws it. */
  private readonly relays = new Map<HTMLElement, Relayed>();
  /** Each block that folds or unfolds, and the end it goes to. */
  private readonly unfoldings = new Map<HTMLElement, 'unfolded' | 'folded'>();
  private readonly drawn = new WeakMap<Element, number>();
  private readonly hidden = new WeakSet<Element>();
  /** Where the page was scrolled to when it was last drawn. */
  private scrolled = window.scrollY;
  private readonly sizes =
    'ResizeObserver' in window
      ? new ResizeObserver((entries) => {
          for (const { target, borderBoxSize } of entries) {
            const size = borderBoxSize[0];
            if (size === undefined) continue;
            // No width: in something hidden, it is not drawn, and what it holds changes at once
            // (a glide would write its box's height, which an unfolding around it would measure).
            if (size.inlineSize === 0) {
              this.drawn.delete(target);
              this.hidden.add(target);
            } else {
              this.drawn.set(target, size.blockSize);
              this.hidden.delete(target);
            }
          }
        })
      : null;

  constructor() {
    const scrolls = (): void => {
      this.scrolled = window.scrollY;
    };
    window.addEventListener('scroll', scrolls, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('scroll', scrolls);
    });
    // A render while a box glides may change what fills it (the room on the screen, given at
    // once): the box and its feet follow it before the page is shown, not on the engine's next
    // frame. Last in the render, once the parts that left in it have given way: a box that a part
    // of this render glides again glides on from where it was shown, not from where it follows.
    afterEveryRender({
      read: () => {
        this.followAll();
      },
    });
  }

  async load(): Promise<void> {
    const { gsap } = await import('gsap');
    // Motion's lists may be empty: a part with nothing in it gives way to another.
    gsap.config({ nullTargetWarn: false });
    this.engine = gsap;
  }

  /**
   * An unfolding of `block`, which must be on the page with its content drawn: `null` while
   * nothing moves. It starts `from` that far unfolded, 0 folded and 1 unfolded, written on the
   * block at once; `ends` are told when it reaches one.
   */
  unfolding(
    block: HTMLElement,
    from: number,
    ends: { readonly unfolded: () => void; readonly folded: () => void },
  ): Unfolding | null {
    const engine = this.playing();
    if (engine === null) return null;
    const ease = MOTION_EASES[this.curve()];
    // As drawn, each box gliding in it where it is: what folds from unfolded starts from the
    // screen.
    let room = this.ownRoom(engine, block);
    let gliding = false;
    const unfolded = (): void => {
      this.unfoldings.delete(block);
      ends.unfolded();
    };
    const folded = (): void => {
      this.unfoldings.delete(block);
      ends.folded();
    };
    const reversed = (): void => {
      // GSAP clears them only at the forward end; a block kept on the page (`Unfolded`) is
      // shown again as it is when nothing moves.
      engine.set(block, { clearProps: UNFOLD_WRITES });
      folded();
    };
    let tween = engine.fromTo(
      block,
      { ...FOLDED, overflowY: 'clip' },
      {
        ...room,
        overflowY: 'clip',
        duration: MOTION_SECONDS,
        ease,
        paused: true,
        clearProps: UNFOLD_WRITES,
        onComplete: unfolded,
        onReverseComplete: reversed,
      },
    );
    // Without telling it the end it may be at.
    tween.progress(from, true);
    // In a glide's time, as a box gliding around what changed in it does, for both to end as one.
    const glide = (to: Room | typeof FOLDED, ended: () => void): void => {
      tween.kill();
      gliding = true;
      tween = engine.to(block, {
        ...to,
        overflowY: 'clip',
        duration: MOTION_SECONDS,
        ease,
        onComplete: () => {
          engine.set(block, { clearProps: UNFOLD_WRITES });
          ended();
        },
      });
    };
    return {
      // `turns` once its tween is started: the rows it re-aims then read each frame the block as
      // that frame draws it, the engine updating its tweens in the order they were made.
      unfold: () => {
        const now = this.still(block, () => this.ownRoom(engine, block));
        if (!gliding && now.height === room.height) {
          tween.play();
        } else {
          room = now;
          glide(now, unfolded);
        }
        this.turns(block, 'unfolded');
      },
      fold: () => {
        if (gliding) glide(FOLDED, folded);
        else tween.reverse();
        this.turns(block, 'folded');
        // GSAP tells of no reverse from a tween's start: one that no frame has unfolded yet folds
        // at once.
        if (!gliding && tween.progress() === 0) {
          tween.kill();
          reversed();
        }
      },
      stop: () => {
        this.unfoldings.delete(block);
        tween.kill();
        if (!gliding) return tween.progress();
        const tall =
          Number.parseFloat(getComputedStyle(block).height) / Number.parseFloat(room.height);
        const curve = engine.parseEase(ease);
        return UNFOLD_STEPS.find((at) => curve(at) >= tall) ?? 1;
      },
    };
  }

  /**
   * `block` now folds or unfolds to `end`: the rows gliding to new places in a list that holds it
   * glide on, from where they are drawn, to where they will then be.
   */
  private turns(block: HTMLElement, end: 'unfolded' | 'folded'): void {
    this.unfoldings.set(block, end);
    for (const list of [...this.reorders.keys()].filter((list) => list.contains(block))) {
      this.reorder(list)();
    }
  }

  /**
   * The room `block`'s own styles give it, its height with its padding and borders as every box is
   * measured, with what it holds as drawn now.
   */
  private ownRoom(engine: Engine, block: HTMLElement): Room {
    const scrolled = window.scrollY;
    const written = block.style.cssText;
    engine.set(block, { clearProps: UNFOLD_WRITES });
    const own = getComputedStyle(block);
    const room: Room = {
      height: own.height,
      opacity: 1,
      marginTop: own.marginTop,
      marginBottom: own.marginBottom,
      paddingTop: own.paddingTop,
      paddingBottom: own.paddingBottom,
      borderTopWidth: own.borderTopWidth,
      borderBottomWidth: own.borderBottomWidth,
    };
    block.style.cssText = written;
    scrollBackTo(scrolled);
    return room;
  }

  /**
   * How much taller `element` will be once every box gliding inside it is still: negative when it
   * will be shorter, 0 when nothing glides in it.
   */
  growth(element: Element): number {
    const now = heightOf(element);
    return this.still(element, () => heightOf(element)) - now;
  }

  /**
   * What `measure` reads with every box gliding inside `within` laid out as it will be once still,
   * then laid out back.
   */
  still<T>(within: Element, measure: () => T): T {
    const gliding = [...this.glides.keys()].filter((box) => within.contains(box));
    const relayed = [...this.relays].filter(([card]) => within.contains(card));
    if (gliding.length === 0 && relayed.length === 0) return measure();
    const scrolled = window.scrollY;
    gliding.push(...relayed.map(([card]) => card));
    const heights = gliding.map((box) => box.style.height);
    for (const box of gliding) box.style.removeProperty('height');
    for (const [card, { still }] of relayed) {
      if (still !== null) card.style.height = `${String(still)}px`;
    }
    try {
      return measure();
    } finally {
      for (const [place, box] of gliding.entries()) box.style.height = heights[place] ?? '';
      scrollBackTo(scrolled);
    }
  }

  /**
   * Scrolls the page down just enough for `element`, as tall as it will be once every box gliding
   * in it is still, to end 10 px above the bottom of the screen, never taking its top off the
   * screen: along with the glides, or at once when nothing moves. Any input of the person meanwhile
   * leaves the page where it is.
   */
  reveal(element: Element): void {
    const { top, bottom } = element.getBoundingClientRect();
    const by = Math.min(bottom + this.growth(element) + REVEAL_ROOM_PX - window.innerHeight, top);
    if (by <= 0) return;
    const from = window.scrollY;
    const scroll = (to: number): void => {
      window.scrollTo({ top: to, behavior: 'instant' });
    };
    const engine = this.playing();
    if (engine === null) {
      scroll(from + by);
      return;
    }
    const scrolled = { top: from };
    const stop = (): void => {
      tween.kill();
      ignoreInput();
    };
    const ignoreInput = onPageInput(stop);
    const tween = engine.to(scrolled, {
      top: from + by,
      duration: MOTION_SECONDS,
      ease: MOTION_EASES[this.curve()],
      onUpdate: () => {
        scroll(scrolled.top);
      },
      onComplete: stop,
    });
  }

  /**
   * `part`, on the page, may take another's place (`Swap`); `marks` is read as it is when it does.
   * The returned function ends it.
   */
  present(part: HTMLElement, marks: Marks): () => void {
    this.parts.add(part);
    this.marks.set(part, marks);
    // For the box around it to glide from how tall it was seen when parts inside it change.
    const unwatch = this.watch(part);
    return () => {
      this.parts.delete(part);
      unwatch();
    };
  }

  /** `part`, on the page, may `grow`. The returned function ends it. */
  watch(part: HTMLElement): () => void {
    this.sizes?.observe(part);
    return () => {
      this.sizes?.unobserve(part);
    };
  }

  /**
   * What `part`, the only one in its box, holds has changed: the box glides from how tall it was
   * last drawn, and what `came` fades in. What it holds is cut as `cut` says (`Grow`).
   */
  grow(part: HTMLElement, came: readonly HTMLElement[], cut: GrowCut): void {
    const engine = this.playing();
    const box = part.parentElement;
    const from = this.drawn.get(part);
    if (engine === null || box === null || from === undefined) return;
    this.glide(engine, box, {
      fills: part,
      feet: cut === 'edge' ? [part] : [],
      from: roomOf(part, from),
      clip: cut !== 'none',
    });
    this.fadeIn(engine, came);
  }

  /**
   * Reads where each element in `list` is drawn now, and stops there the rows' glide. The function
   * it returns, called once the list has changed and what comes or goes in it has started to,
   * glides each one that changed place from there to where it will be once still; one that goes
   * folds where it was. What moves up is drawn over what it passes.
   */
  reorder(list: HTMLElement): () => void {
    const engine = this.playing();
    if (engine === null) {
      // Less motion asked for as they glide: kept on, the glide would draw them where the list
      // had put them.
      this.reorders.get(list)?.progress(1);
      return () => undefined;
    }
    const placeOf = (element: Element): number =>
      element.getBoundingClientRect().top - list.getBoundingClientRect().top;
    const was = [...list.children].map((element) => ({
      element: element as HTMLElement,
      at: placeOf(element),
    }));
    this.reorders.get(list)?.kill();
    this.reorders.delete(list);
    return () => {
      for (const { element } of was) {
        for (const written of MOVE_WRITES) element.style.removeProperty(written);
      }
      const moved = was.filter(({ element, at }) => placeOf(element) !== at);
      const still = this.stillPlaces(engine, list, placeOf);
      // On one curve, whatever folds or unfolds around it meanwhile: following the layout as that
      // plays it, a row would go past its place and back.
      const paths = moved.map(({ element, at }) => ({
        element,
        from: at,
        to: element.inert ? at : (still.get(element) ?? at),
        by: 0,
      }));
      const progress = { done: 0 };
      const follow = (): void => {
        const laid = paths.map(({ element, by }) => placeOf(element) - by);
        for (const [place, path] of paths.entries()) {
          path.by = path.from + (path.to - path.from) * progress.done - (laid[place] ?? 0);
          path.element.style.translate = `0px ${String(path.by)}px`;
        }
      };
      for (const { element, from, to } of paths) {
        // The distance, not 1: of those that move up, the one that goes furthest passes the
        // others.
        element.style.zIndex = String(Math.ceil(from - to));
      }
      // At once, not on the engine's next frame: the page is never drawn with them in their new
      // places.
      follow();
      const glide = engine.to(progress, {
        done: 1,
        duration: MOTION_SECONDS,
        ease: MOTION_EASES[this.curve()],
        onUpdate: follow,
        onComplete: () => {
          this.reorders.delete(list);
          for (const { element } of paths) {
            for (const written of MOVE_WRITES) element.style.removeProperty(written);
          }
        },
      });
      this.reorders.set(list, glide);
    };
  }

  /**
   * Where each element of `list` will be once still: every box gliding in it, and every block
   * folding or unfolding in it, at its end.
   */
  private stillPlaces(
    engine: Engine,
    list: HTMLElement,
    placeOf: (element: Element) => number,
  ): Map<Element, number> {
    return this.still(list, () => {
      const scrolled = window.scrollY;
      const ending = [...this.unfoldings]
        .filter(([block]) => list.contains(block))
        .map(([block, end]) => ({ block, end, written: block.style.cssText }));
      for (const { block, end } of ending) {
        if (end === 'folded') block.style.display = 'none';
        else engine.set(block, { clearProps: UNFOLD_WRITES });
      }
      const places = new Map([...list.children].map((child) => [child, placeOf(child)]));
      for (const { block, written } of ending) block.style.cssText = written;
      scrollBackTo(scrolled);
      return places;
    });
  }

  appear(element: HTMLElement): void {
    const engine = this.playing();
    if (engine !== null) this.fadeIn(engine, [element]);
  }

  /**
   * `going`, a part that left (`Swap`), gives way to the part that came in its box, if one did;
   * `gone` takes it off the page: once it has faded; at once when nothing came, nothing moves, it
   * is in something hidden or the parts change by cut.
   * Parts inside another part, in a box that holds more than them (a column of the summary, its
   * boxes or its hours under its header), glide the box of the part around them instead, from how
   * tall it was last drawn: the card glides once as a whole, also when several of them change at
   * once.
   */
  giveWay(going: HTMLElement, gone: () => void): void {
    const box = going.parentElement;
    const coming = [...this.parts].find((part) => part !== going && part.parentElement === box);
    const engine = this.playing();
    if (box === null || coming === undefined || engine === null || this.hidden.has(going)) {
      gone();
      return;
    }
    if (this.changesByCut(going, coming)) {
      // What was still fading out under the part that goes would show under the one that comes.
      this.crossfades.get(box)?.finish();
      gone();
      if (this.glides.has(box)) {
        // Its glide was to the part that went, which has no height off the page. Out of the flow
        // first: Angular takes it off only after this returns, and the glide measures where the
        // part that came is.
        going.style.display = 'none';
        this.glide(engine, box, { fills: coming, feet: [coming], from: heightOf(box) });
      }
      return;
    }
    this.crossfade(engine, box, { going, coming }, gone);
    // Measured with the part that goes out of the flow: what fills the box is as it will be.
    const around = this.around(box);
    if (around === null) {
      this.glide(engine, box, { fills: coming, feet: [going, coming], from: roomOf(going) });
    } else if (around.parentElement !== null) {
      const from = roomOf(around, this.drawn.get(around));
      this.glide(engine, around.parentElement, { fills: around, feet: [around], from });
    }
  }

  /**
   * `going`, a card that gives way, and `coming`, the card that takes its place over it, glide as
   * one card from `going`'s height to `coming`'s: both drawn down to one bottom edge, which moves,
   * what they hold cut at it, and what `going` holds where it was. `coming` gets its own height
   * back at the end; `going` keeps the one it glided to for as long as it is seen.
   */
  relay(going: HTMLElement, coming: HTMLElement): void {
    const engine = this.playing();
    if (engine === null) return;
    const goingDrawn = going.getBoundingClientRect().top;
    const goingTop = goingDrawn - movedOf(going);
    const comingTop = coming.getBoundingClientRect().top - movedOf(coming);
    const tops = new Map([
      [going, goingTop],
      [coming, comingTop],
    ]);
    const edge = { at: goingDrawn + heightOf(going) };
    const to = comingTop + heightOf(coming);
    const follow = (): (() => void) => {
      // At the edge as it is drawn: the card that comes may still rise to its place.
      const heights = [...tops].map(
        ([card, top]) => [card, edge.at - top - movedOf(card)] as const,
      );
      return () => {
        for (const [card, height] of heights) {
          if (this.relays.get(card)?.follow === follow) card.style.height = `${String(height)}px`;
        }
      };
    };
    engine.to(edge, {
      at: to,
      duration: MOTION_SECONDS,
      ease: MOTION_EASES[this.curve()],
      onUpdate: () => {
        follow()();
      },
      onComplete: () => {
        for (const card of tops.keys()) {
          if (this.relays.get(card)?.follow === follow) this.relays.delete(card);
        }
        if (this.relays.has(coming)) return;
        coming.style.removeProperty('height');
        coming.style.removeProperty('overflow-y');
      },
    });
    pinPlaced(going);
    this.relays.set(going, { follow, still: to - goingTop });
    this.relays.set(coming, { follow, still: null });
    for (const card of tops.keys()) card.style.overflowY = 'clip';
    follow()();
  }

  private changesByCut(going: HTMLElement, coming: HTMLElement): boolean {
    const byCut = this.marked(going).byCut() || this.marked(coming).byCut();
    return byCut && Math.abs(roomOf(going) - roomOf(coming)) < 1;
  }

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
      if (this.crossfades.get(box) === crossfade) {
        this.crossfades.delete(box);
        for (const written of CROSSFADE_WRITES) box.style.removeProperty(written);
      }
      gone();
    };
    const brief = this.marked(going).brief() || this.marked(coming).brief();
    const seconds = brief ? BRIEF_FADE_SECONDS : FADE_SECONDS;
    const fadeIn = this.fadeIn(engine, comingFades, seconds);
    const crossfade: Crossfade = {
      fadeIn,
      finish: () => {
        fadeOut.kill();
        leave();
      },
    };
    this.crossfades.set(box, crossfade);
    // When brief, as the part that comes fades in over it; else once it has. At the pace of a whole
    // fade, from as far as it had faded in. Last: a brief part never seen has nothing to fade, and
    // the engine ends a tween of no length with no delay before it returns, calling `leave`.
    const opacity = goingFades[0]?.style.opacity ?? '';
    const seen = opacity === '' ? 1 : Number(opacity);
    const fadeOut = engine.to(goingFades, {
      opacity: 0,
      delay: brief ? 0 : seconds,
      duration: seconds * seen,
      ease: 'none',
      onComplete: leave,
    });
  }

  private fadeIn(engine: Engine, elements: readonly HTMLElement[], seconds = FADE_SECONDS): Tween {
    // Unseen at once, not on the engine's next frame: the page is never drawn with it seen.
    return engine.fromTo(
      [...elements],
      { opacity: 0 },
      { opacity: 1, duration: seconds, ease: 'none', clearProps: 'opacity', lazy: false },
    );
  }

  private glide(
    engine: Engine,
    box: HTMLElement,
    {
      fills,
      feet,
      from,
      clip = true,
    }: {
      readonly fills: HTMLElement;
      readonly feet: readonly HTMLElement[];
      readonly from: number;
      readonly clip?: boolean;
    },
  ): void {
    const before = this.glides.get(box);
    before?.glide.kill();
    const start = before === undefined ? from : heightOf(box);
    if (clip) box.style.clipPath = GLIDE_CLIP;
    const carried = [...new Set([...(before?.feet ?? []), ...feet])];
    const footOf = carried.map((part) => {
      const foot = this.foot(part);
      return { part, foot, rest: restOf(part, foot) };
    });
    const cut = new Set(before?.cut);
    const progress = { done: 0 };
    // Written as they are, not rounded: the box glides on from the fraction of a pixel it was at.
    const follow = (): (() => void) => {
      // A curve may go past its end.
      const height = Math.max(0, start + (roomOf(fills) - start) * progress.done);
      const shown = box.getBoundingClientRect();
      // 1 while the box has no height to tell it by.
      const scale = shown.height / heightOf(box) || 1;
      const drawn = footOf.map(({ part, foot, rest }) => ({
        foot,
        by: `0px ${String(height - roomOf(part))}px`,
        rest: rest.map((element) => ({
          element,
          below: (element.getBoundingClientRect().bottom - shown.top) / scale - height,
        })),
      }));
      return () => {
        box.style.height = `${String(height)}px`;
        for (const { foot, by, rest } of drawn) {
          for (const element of foot) element.style.translate = by;
          for (const { element, below } of rest) {
            element.style.clipPath = `inset(-100vh -100vw ${String(below)}px -100vw)`;
            cut.add(element);
          }
        }
      };
    };
    // Further up than its end, something else moved the page, as the focus on its way to a day.
    const atEnd = scrolledToEnd();
    // At once, not on the engine's next frame: the page is never drawn with the box's foot apart.
    follow()();
    if (atEnd) scrollBackTo(this.scrolled);
    const glide = engine.to(progress, {
      done: 1,
      duration: MOTION_SECONDS,
      ease: MOTION_EASES[this.curve()],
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
    // Added after every glide's tween, so that the engine plays it after them in each frame.
    this.follower?.kill();
    this.follower = engine.to(
      { done: 0 },
      {
        done: 1,
        duration: MOTION_SECONDS,
        onUpdate: () => {
          this.followAll();
        },
      },
    );
  }

  private followAll(): void {
    // Everything read before anything is written, for the page to be laid out once. The cards that
    // relay too: one that comes may start to rise to its place only now (a step that enters).
    const follows = new Set(
      [...this.glides.values(), ...this.relays.values()].map(({ follow }) => follow),
    );
    const draws = [...follows].map((follow) => follow());
    for (const draw of draws) draw();
  }

  /**
   * The outermost part around `box`, whose own box glides in its place, when `box` holds more than
   * its parts: its glide is to the height of the part that comes, which would leave the rest out.
   */
  private around(box: HTMLElement): HTMLElement | null {
    if ([...box.children].every((child) => this.marks.has(child as HTMLElement))) return null;
    let around: HTMLElement | null = null;
    for (let element: HTMLElement | null = box; element !== null; element = element.parentElement) {
      if (this.parts.has(element)) around = element;
    }
    return around;
  }

  private marked(part: HTMLElement): Marks {
    return this.marks.get(part) ?? { foot: null, cuts: [], brief: () => false, byCut: () => false };
  }

  private fading(part: HTMLElement): HTMLElement[] {
    const { cuts } = this.marked(part);
    return [...part.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && !cuts.includes(child),
    );
  }

  private foot(part: HTMLElement): HTMLElement[] {
    const foot: HTMLElement[] = [];
    let element: Element | null = this.marked(part).foot;
    while (element instanceof HTMLElement) {
      foot.push(element);
      element = element.nextElementSibling;
    }
    return foot;
  }

  private playing(): Engine | null {
    if (this.engine === null) return null;
    return window.matchMedia(REDUCED_MOTION_QUERY).matches ? null : this.engine;
  }
}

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
 * A block that unfolds as it opens and folds before it closes; shown at once when it opens with
 * the first render of its directive. Opened again while it folds, it turns round, or, when
 * `renews`, a new block from `show` takes its place at once and unfolds from as far as it had
 * folded. `hide` is told once it has folded, unless its view is gone by then.
 */
class Folding {
  private block: HTMLElement | null = null;
  private moving: Unfolding | null = null;
  private closing = false;
  private gone = false;

  constructor(
    private readonly motion: Motion,
    private readonly injector: Injector,
    private readonly ends: {
      readonly show: () => HTMLElement;
      readonly hide: () => void;
      readonly renews: boolean;
    },
  ) {
    injector.get(DestroyRef).onDestroy(() => {
      this.gone = true;
      // A fold plays on to its end: what holds the block may keep it on the page as it leaves
      // (`Swap`, `GiveWay`), and stopped half way it would keep its room there, holding a part's
      // foot that much above the box's edge.
      if (!this.closing) this.moving?.stop();
    });
  }

  open(first: boolean): void {
    const going = this.block;
    if (going !== null && !(this.closing && this.ends.renews)) {
      // Open already, or folding: it turns round, to the room of what it holds once drawn.
      this.closing = false;
      going.inert = false;
      afterNextRender(
        {
          write: () => {
            if (this.block === going && !this.closing) this.moving?.unfold();
          },
        },
        { injector: this.injector },
      );
      return;
    }
    const from = this.moving?.stop() ?? 0;
    if (going !== null) this.ends.hide();
    this.moving = null;
    this.closing = false;
    const block = this.ends.show();
    block.inert = false;
    this.block = block;
    if (first) return;
    // Measured once its content is drawn, before the page is painted.
    afterNextRender(
      {
        write: () => {
          if (this.block !== block) return;
          this.moving = this.unfolding(block, from);
          this.moving?.unfold();
        },
      },
      { injector: this.injector },
    );
  }

  close(): void {
    const block = this.block;
    if (block === null) return;
    // Unfolded and still, it folds from its height as it is now.
    this.moving ??= this.unfolding(block, 1);
    if (this.moving === null) {
      this.hide();
      return;
    }
    this.closing = true;
    // Out of reach as it goes: a second press of what it holds (a double click) would act again.
    block.inert = true;
    this.moving.fold();
  }

  private unfolding(block: HTMLElement, from: number): Unfolding | null {
    return this.motion.unfolding(block, from, {
      unfolded: () => {
        this.moving = null;
      },
      folded: () => {
        // Its view is gone, and with its own styles back it would take its whole room again.
        if (this.gone) block.style.display = 'none';
        else this.hide();
      },
    });
  }

  private hide(): void {
    this.moving = null;
    this.block = null;
    this.closing = false;
    this.ends.hide();
  }
}

function follow(open: () => boolean, folding: Folding): void {
  let first = true;
  effect(() => {
    const opened = open();
    untracked(() => {
      if (opened) folding.open(first);
      else folding.close();
    });
    first = false;
  });
}

export interface UnfoldContext<T> {
  readonly $implicit: T;
  readonly appUnfold: T;
}

/**
 * `*appUnfold="shown"` on one element, in place of `@if (shown)`, `as` included: it unfolds as it
 * comes and folds before it goes. Closed while it unfolds, it folds from where it is; opened again
 * while it folds, a new element takes its place at once and unfolds from there. What it folds keeps
 * the last value it was given. When what holds it goes while it folds, the fold plays on to its end
 * and the element then leaves the flow; while it unfolds, it stops where it is. Shown at once when
 * the page first draws it.
 */
@Directive({ selector: '[appUnfold]' })
export class Unfold<T> {
  readonly appUnfold = input.required<T>();

  private readonly context: { $implicit: T | null; appUnfold: T | null } = {
    $implicit: null,
    appUnfold: null,
  };

  constructor() {
    const template = inject<TemplateRef<UnfoldContext<T>>>(TemplateRef);
    const container = inject(ViewContainerRef);
    let shown: HTMLElement | null = null;
    const folding = new Folding(inject(Motion), inject(Injector), {
      show: () => {
        shown = container.createEmbeddedView(template, this.context as UnfoldContext<T>)
          .rootNodes[0] as HTMLElement;
        return shown;
      },
      hide: () => {
        // What it holds that Angular animates as it leaves (`ComeAndGo`, `Swap`) keeps it on the
        // page until Angular's next render, which may come after a frame is drawn: with its own
        // styles back, it would show whole in that frame.
        if (shown !== null) shown.style.display = 'none';
        shown = null;
        container.clear();
      },
      // A new element, for a live region around it to tell of it as it does of what `@if` brings.
      renews: true,
    });
    follow(() => {
      const shown = this.appUnfold();
      if (!shown) return false;
      this.context.$implicit = shown;
      this.context.appUnfold = shown;
      return true;
    }, folding);
  }

  // Only the template compiler reads it, for the types: its parameters are what it looks for.
  /* eslint-disable @typescript-eslint/no-unused-vars */
  static ngTemplateContextGuard<T>(
    unfold: Unfold<T>,
    context: unknown,
  ): context is UnfoldContext<Exclude<T, false | 0 | '' | null | undefined>> {
    // Stryker disable next-line all
    return true;
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */
}

/**
 * `[appUnfolded]="open"` on an element that stays on the page, hidden while closed, so that what it
 * holds keeps its state: it unfolds as it opens and folds before it hides; a change while it moves
 * turns it round. When what holds it goes while it folds, the fold plays on to its end and the
 * element then leaves the flow. Shown at once when the page first draws it open.
 */
@Directive({ selector: '[appUnfolded]' })
export class Unfolded {
  readonly appUnfolded = input.required<boolean>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Written here, not bound: hidden in the same frame as it ends folded, its own styles back.
    host.hidden = true;
    const folding = new Folding(inject(Motion), inject(Injector), {
      show: () => {
        host.hidden = false;
        return host;
      },
      hide: () => {
        host.hidden = true;
      },
      renews: false,
    });
    follow(() => this.appUnfolded(), folding);
  }
}

const arriving = new WeakSet<Element>();

/**
 * Keeps Angular from taking `host` off the page before its leave is complete: Angular takes a
 * leaving element away at once when it puts another element right after it (its
 * cancelLeavingNodes), moved or new, and at any `animationend` in it. Call what it returns just
 * before completing the leave.
 */
export function holdLeave(host: HTMLElement): () => void {
  const after = document.createComment('');
  host.after(after);
  host.addEventListener(
    'animationend',
    (ended) => {
      ended.stopPropagation();
    },
    { capture: true },
  );
  return () => {
    after.remove();
  };
}

/**
 * On an element that a `@for` brings and takes away, such as a row of a list: it unfolds as it
 * comes, and folds before it goes, out of reach meanwhile, from where it is when it goes as it
 * comes; what is under it follows. It comes and goes at once when none of the elements beside it
 * stays, as with what holds them.
 */
@Directive({
  selector: '[appComeAndGo]',
  host: { '(animate.enter)': 'enter($event)', '(animate.leave)': 'leave($event)' },
})
export class ComeAndGo {
  private readonly motion = inject(Motion);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  // Angular tells of an element that a `@for` moves as another leaves as if it came.
  private came = false;

  private coming: Unfolding | null = null;
  // Angular tells of one leave twice when the element is in a branch of an `@if` in the `@for`:
  // each is told once it has gone.
  private readonly leaves: AnimationCallbackEvent[] = [];
  private folded = (): void => undefined;

  protected enter(event: AnimationCallbackEvent): void {
    const { host } = this;
    event.animationComplete();
    if (this.came) return;
    this.came = true;
    arriving.add(host);
    // Once every element that comes with it is marked and drawn; unmarked only after each of them
    // has looked, their checks being queued before this one's unmarking.
    queueMicrotask(() => {
      const stays = this.othersStay();
      queueMicrotask(() => {
        arriving.delete(host);
      });
      if (!stays) return;
      this.coming = this.unfolding(0);
      this.coming?.unfold();
    });
  }

  protected leave(event: AnimationCallbackEvent): void {
    const { host } = this;
    this.leaves.push(event);
    if (this.leaves.length > 1) return;
    // Marked as leaving for those beside it; and `inert` reaches the focus only once the page is
    // next drawn.
    host.inert = true;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && host.contains(focused)) focused.blur();
    // Once every element that leaves with it is marked.
    queueMicrotask(() => {
      const folding = this.othersStay() ? (this.coming ?? this.unfolding(1)) : null;
      if (folding === null) {
        this.gone();
        return;
      }
      const letGo = holdLeave(host);
      this.folded = () => {
        letGo();
        // Angular takes it away only once this task ends: with its own styles back, what else
        // moves in this frame would measure it whole.
        host.style.display = 'none';
        this.gone();
      };
      folding.fold();
    });
  }

  private othersStay(): boolean {
    const { host } = this;
    return [...(host.parentElement?.children ?? [])].some(
      (other) => other !== host && !arriving.has(other) && !(other as HTMLElement).inert,
    );
  }

  private unfolding(from: number): Unfolding | null {
    return this.motion.unfolding(this.host, from, {
      unfolded: () => {
        this.coming = null;
      },
      folded: () => {
        this.folded();
      },
    });
  }

  private gone(): void {
    for (const leave of this.leaves) leave.animationComplete();
  }
}

/**
 * `[appReorder]="items"` on the element around a `@for` of `items`, a flex column: when `items`
 * changes, each element that changes place glides there from where it was drawn, and one that
 * goes (`ComeAndGo`) folds where it was; what moves up is drawn over what it passes. Its place
 * changes at once while nothing moves.
 */
@Directive({
  selector: '[appReorder]',
  // For what moves in it to be drawn over what it passes there, and nowhere else.
  host: { style: 'isolation: isolate' },
})
export class Reorder implements OnChanges {
  readonly appReorder = input.required<unknown>();
  private readonly motion = inject(Motion);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private glide = (): void => undefined;
  private changes = 0;

  // Angular tells an element's directives of a change before the `@for` inside it moves what it
  // holds. Changed again in the same render, by its hooks, the rows were not drawn in between: they
  // glide once, from the first change's reading, after the last one's render.
  ngOnChanges(): void {
    if (this.changes === 0) this.glide = this.motion.reorder(this.host);
    this.changes += 1;
    const change = this.changes;
    afterNextRender(
      {
        // Angular starts what comes or goes in an earlier phase, and `ComeAndGo` folds what comes
        // in a task it queues there: those after it are then where they are drawn first.
        read: () => {
          queueMicrotask(() => {
            if (change < this.changes) return;
            this.changes = 0;
            this.glide();
          });
        },
      },
      { injector: this.injector },
    );
  }
}

/**
 * On each of the parts that take each other's place in one box: the branches of an `@if` and its
 * `@else` that hold nothing else. A part that goes with none coming, as when what holds the box
 * goes, leaves at once. `appSwap="brief"` on either part: the one that goes fades out as the one
 * that comes fades in, both quicker, for large parts whose texts would show over each other.
 * `appSwap="cut"` on either part, for texts: where the box keeps its height they change at once.
 */
@Directive({ selector: '[appSwap]', host: { '(animate.leave)': 'leave($event)' } })
export class Swap {
  readonly appSwap = input<'' | 'brief' | 'cut'>('');
  private readonly motion = inject(Motion);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly marks: Marks = {
    foot: null,
    cuts: [],
    brief: () => this.appSwap() === 'brief',
    byCut: () => this.appSwap() === 'cut',
  };

  constructor() {
    inject(DestroyRef).onDestroy(this.motion.present(this.host, this.marks));
  }

  markFoot(element: HTMLElement): void {
    this.marks.foot = element;
  }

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
 * On an element that is alone in its box, its parent: when what it is given changes, the box
 * glides to the height the element has then, what is under the box going with it, and the
 * element's new children fade in. Its height changes at once for anything else.
 */
@Directive({ selector: '[appGrow]' })
export class Grow {
  readonly appGrow = input.required<unknown>();
  /**
   * Where what the element holds is cut while the box glides: at the box's bottom edge (`edge`);
   * the box's `--glide-overhang` below it (`overhang`), for the shadows of what it holds, where
   * that room under the box is empty; or not at all (`none`), drawn whole where the box places it,
   * so past its edges by up to what the box has left to grow: for what changes height by little
   * and casts shadows under it, where the room around the box takes that much.
   */
  readonly appGrowCut = input<GrowCut>('edge');

  constructor() {
    const motion = inject(Motion);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    inject(DestroyRef).onDestroy(motion.watch(host));
    let before: readonly Element[] = [];
    // Not in the last phase of the render, where `Motion` moves the boxes that glide already: this
    // one's glides on from where it was shown.
    afterRenderEffect(() => {
      this.appGrow();
      const held = [...host.children] as HTMLElement[];
      const came = held.filter((child) => !before.includes(child));
      untracked(() => {
        motion.grow(host, came, this.appGrowCut());
      });
    });
    // After the effect, in every render: what comes in a render of its own (an `Unfold` inside) is
    // not new when what the element is given changes later.
    afterEveryRender({
      read: () => {
        before = [...host.children];
      },
    });
  }
}

/**
 * On the element that starts the foot of a part (`Swap`), at the top of the part's own template: it
 * and what follows it in the part travel with the bottom edge of the box while it glides, and only
 * they show below that edge.
 */
@Directive({ selector: '[appSwapFoot]' })
export class SwapFoot {
  constructor() {
    inject(Swap).markFoot(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  }
}

/**
 * On an element of a part (`Swap`) at the top of the part's own template, such as a step's
 * question: whole at once in the part that comes and gone at once from the part that goes, while
 * the rest fades.
 */
@Directive({ selector: '[appSwapCut]' })
export class SwapCut {
  constructor() {
    inject(Swap).markCut(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  }
}
