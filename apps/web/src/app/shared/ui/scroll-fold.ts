import {
  DestroyRef,
  Directive,
  ElementRef,
  afterEveryRender,
  afterRenderEffect,
  inject,
  input,
  signal,
} from '@angular/core';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Smooth scrolling and zoom leave fractions behind. */
const TOLERANCE_PX = 0.5;

/**
 * A box that shows only `fold` of its children, and no more than fit in `foldHeight` pixels, and
 * scrolls the rest a child at a time, for the buttons that call `back()` and `forward()`. It is
 * exactly as tall as the children it shows with its padding and border, so none is cut, and
 * measures itself again when a child joins or leaves, grows or shrinks, and when it is shown after
 * being hidden. While some children are out of sight `folded()` is true and it has the class
 * `folded`, for its stylesheet to let it scroll and hide the scrollbar. Used as
 * `<div [appScrollFold]="fold" [foldHeight]="limit" #box="appScrollFold">`.
 */
@Directive({
  selector: '[appScrollFold]',
  exportAs: 'appScrollFold',
  host: {
    '(scroll)': 'locate()',
    '(scrollend)': 'rest()',
  },
})
export class ScrollFold {
  /**
   * How many children show before the box scrolls; `null` sets no count, and only `foldHeight` may
   * fold the box.
   */
  readonly appScrollFold = input.required<number | null>();
  /** The most the box may measure, border included; `null` sets no limit. */
  readonly foldHeight = input<number | null>(null);
  /**
   * The child at the top of the box the first time it folds in sight; from then on the box stays
   * where the reader takes it.
   */
  readonly foldStart = input(0);
  /** The fewest children `foldHeight` leaves in sight, however short it is. */
  readonly foldLeast = input(1);
  /**
   * A child the box keeps in sight, as a choice the page has made for the reader: brought there
   * with the least scroll, at once whenever the box is shown or folds and smoothly when it names
   * another one; `null` keeps none.
   */
  readonly foldSight = input<number | null>(null);

  readonly folded = signal(false);

  /**
   * How many pixels `foldHeight` leaves under the box as it is drawn, for the page to put
   * something there without taking a child from the box: negative when even the fewest children
   * pass it, `null` without a limit.
   */
  readonly spare = signal<number | null>(null);

  readonly atStart = signal(true);
  readonly atEnd = signal(true);

  private readonly box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly held = signal(0);
  private readonly tall = signal(0);
  private readonly resized = signal(0);
  private readonly watched = new Set<Element>();
  private last: { laidOut: boolean; folded: boolean; sight: number | null } = {
    laidOut: false,
    folded: false,
    sight: null,
  };
  private opened = false;
  /**
   * Where the move under way will leave the box, for the next one to count from there: a press
   * given while the box still slides would otherwise ask for the same child again. `null` once
   * the box rests, and always in a browser that never tells when a scroll ends.
   */
  private heading: number | null = null;

  constructor() {
    const observer =
      'ResizeObserver' in window
        ? new ResizeObserver(() => {
            this.resized.update((count) => count + 1);
          })
        : undefined;
    observer?.observe(this.box);
    inject(DestroyRef).onDestroy(() => {
      observer?.disconnect();
    });
    // Read before the measure below, so that a child that joins or grows, or the box shown, is
    // measured in the same render.
    afterEveryRender({
      earlyRead: () => {
        this.held.set(this.box.children.length);
        this.tall.set(this.box.scrollHeight);
        if (observer !== undefined) this.watch(observer);
      },
    });
    // In the write phase, though it reads too: an unfolding that shows this box after it was hidden
    // (`Unfolded`) is measured later in that phase. If the box waited for a later one, it would
    // still have the height it had while hidden, and the unfolding would end in a jump.
    afterRenderEffect({
      write: () => {
        this.held();
        this.resized();
        // Hidden, the box has nothing laid out: no place to open at, nothing to bring into sight.
        const laidOut = this.tall() > 0;
        const limit = this.foldHeight();
        const shown = this.shown(this.appScrollFold(), limit, this.foldLeast());
        const folded = shown < this.box.children.length;
        const height = this.heightOf(shown);
        this.box.style.blockSize = folded ? `${String(height)}px` : '';
        this.spare.set(limit === null ? null : limit - height);
        // Marked here, with its height, and not by a binding, which would mark it a render late: a
        // box whose stylesheet lets it scroll only once folded would not move for what is asked of
        // it in this render, its first place or a child to bring into sight.
        this.box.classList.toggle('folded', folded);
        this.folded.set(folded);
        if (folded && laidOut && !this.opened) {
          // Before `locate()`, so the buttons are right from the first render.
          this.box.scrollTop = this.stops()[this.foldStart()] ?? 0;
          this.opened = true;
        }
        this.keepInSight(laidOut, folded);
        this.locate();
      },
    });
  }

  /** One child up: the one above the top, or the one cut by it. */
  back(): void {
    const above = this.stops().filter((stop) => stop < this.from() - TOLERANCE_PX);
    this.scroll(above.at(-1) ?? 0);
  }

  /** One child down, or as far as the box scrolls. */
  forward(): void {
    const below = this.stops().find((stop) => stop > this.from() + TOLERANCE_PX);
    this.scroll(Math.min(below ?? Infinity, this.end()));
  }

  /**
   * The child `back()` or `forward()` would bring into sight, without moving: the last one above
   * the top, or the first one cut by the bottom or below it. The first child when nothing is
   * above, the last when nothing is below.
   */
  nextHidden(direction: 'back' | 'forward'): number {
    const { scrollTop } = this.box;
    const stops = this.stops();
    if (direction === 'back') {
      return Math.max(stops.filter((stop) => stop < scrollTop - TOLERANCE_PX).length - 1, 0);
    }
    const bottom = scrollTop + this.sight();
    const children = this.children();
    const cut = children.findIndex(
      ({ offsetHeight }, index) => (stops[index] ?? 0) + offsetHeight > bottom + TOLERANCE_PX,
    );
    return cut === -1 ? children.length - 1 : cut;
  }

  /**
   * Brings the children `first` to `last` into sight with the least scroll: nothing when they are
   * whole in sight already, inside the padding; `first` at the top when they start above it or do
   * not all fit; else `last` at the bottom of what the box shows. A place before the first child
   * is the first, and one after the last is the last.
   */
  reveal(first: number, last: number): void {
    this.bring(first, last, false);
  }

  protected locate(): void {
    const { scrollTop } = this.box;
    this.atStart.set(scrollTop <= TOLERANCE_PX);
    this.atEnd.set(scrollTop >= this.end() - TOLERANCE_PX);
  }

  protected rest(): void {
    this.heading = null;
  }

  private bring(first: number, last: number, atOnce: boolean): void {
    const children = this.children();
    const within = (place: number): number => Math.min(Math.max(place, 0), children.length - 1);
    const lastChild = children[within(last)];
    if (lastChild === undefined) return;
    const stops = this.stops();
    const top = stops[within(first)] ?? 0;
    const bottom = (stops[within(last)] ?? 0) + lastChild.offsetHeight;
    const from = this.from();
    const sight = this.sight();
    const startsAbove = top < from - TOLERANCE_PX;
    if (!startsAbove && bottom <= from + sight + TOLERANCE_PX) return;
    const fits = bottom - top <= sight + TOLERANCE_PX;
    const wanted = Math.min(startsAbove || !fits ? top : bottom - sight, this.end());
    // Already there: a scroll that moves nothing never tells that it ended.
    if (Math.abs(wanted - from) <= TOLERANCE_PX) return;
    if (atOnce) this.box.scrollTop = wanted;
    else this.scroll(wanted);
  }

  private keepInSight(laidOut: boolean, folded: boolean): void {
    const sight = this.foldSight();
    const appears = laidOut && (!this.last.laidOut || (folded && !this.last.folded));
    const named = sight !== this.last.sight;
    this.last = { laidOut, folded, sight };
    if (sight === null || !laidOut) return;
    if (appears) this.bring(sight, sight, true);
    else if (named) this.bring(sight, sight, false);
  }

  private watch(observer: ResizeObserver): void {
    const children = new Set(Array.from(this.box.children));
    for (const child of this.watched) {
      if (children.has(child)) continue;
      observer.unobserve(child);
      this.watched.delete(child);
    }
    for (const child of children) {
      if (this.watched.has(child)) continue;
      observer.observe(child);
      this.watched.add(child);
    }
  }

  private from(): number {
    return this.heading ?? this.box.scrollTop;
  }

  private shown(fold: number | null, maxHeight: number | null, least: number): number {
    let shown = Math.min(fold ?? Infinity, this.box.children.length);
    if (maxHeight === null) return shown;
    while (shown > least && this.heightOf(shown) > maxHeight) shown -= 1;
    return shown;
  }

  private heightOf(count: number): number {
    const last = this.children()[count - 1];
    const stop = this.stops()[count - 1];
    if (last === undefined || stop === undefined) return 0;
    const { paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = getComputedStyle(
      this.box,
    );
    const edges = [paddingTop, paddingBottom, borderTopWidth, borderBottomWidth].map(pixels);
    return edges.reduce((height, edge) => height + edge, stop + last.offsetHeight);
  }

  /** The scroll positions that put each child at the top, below the padding. */
  private stops(): number[] {
    const children = this.children();
    const origin = children[0]?.offsetTop ?? 0;
    return children.map(({ offsetTop }) => offsetTop - origin);
  }

  // Measured by their layout: the box may be inside something drawn at another size.
  private children(): HTMLElement[] {
    return Array.from(this.box.children) as HTMLElement[];
  }

  private sight(): number {
    const { paddingTop, paddingBottom } = getComputedStyle(this.box);
    return this.box.clientHeight - pixels(paddingTop) - pixels(paddingBottom);
  }

  private end(): number {
    return Math.max(this.box.scrollHeight - this.box.clientHeight, 0);
  }

  private scroll(top: number): void {
    const behavior = window.matchMedia(REDUCED_MOTION_QUERY).matches ? 'instant' : 'smooth';
    this.heading = 'onscrollend' in window ? top : null;
    this.box.scrollTo({ top, behavior });
  }
}

function pixels(length: string): number {
  return Number.parseFloat(length) || 0;
}
