import { Component, ElementRef, computed, inject, input, viewChild } from '@angular/core';
import { type LensView, type Point, type Shot, poseOf, px, sharpBandOf } from './lens-pose';

// Each layer blurs what is under it by `radius` and lets it through untouched within `clear` of
// the sharp band's middle, in shares of the tile across the band; its blur is whole from `whole`
// on. Stacked, they blur more the further from the band.
const LAYERS = [
  { radius: '0.7px', clear: 0.07, whole: 0.2 },
  { radius: '1.4px', clear: 0.14, whole: 0.3 },
  { radius: '2.6px', clear: 0.24, whole: 0.42 },
  { radius: '4.5px', clear: 0.34, whole: 0.5 },
];

const DISSOLVE_MS = 500;

interface Layer {
  readonly radius: string;
  readonly wholeBefore: string;
  readonly clearBefore: string;
  readonly clearAfter: string;
  readonly wholeAfter: string;
}

/**
 * Draws the card it holds as a tile, a detail of it as a macro photograph would show it, as the
 * card itself, or on its way from one to the other: always the same card. It takes the card's own
 * room on the page whatever it draws.
 */
@Component({
  selector: 'app-card-lens',
  styleUrl: './card-lens.scss',
  // The blurs beside the glass, not in it: a blur's mask is lost inside an element cut by a
  // `clip-path`.
  template: `
    <div class="plate"></div>
    <div class="glass">
      <div #posed class="posed"><ng-content /></div>
    </div>
    @for (layer of layers(); track $index) {
      <div
        class="blur"
        [style.--radius]="layer.radius"
        [style.--whole-before]="layer.wholeBefore"
        [style.--clear-before]="layer.clearBefore"
        [style.--clear-after]="layer.clearAfter"
        [style.--whole-after]="layer.wholeAfter"
      ></div>
    }
    <div class="light"></div>
    <div class="rim"></div>
  `,
  host: { '[style.--lens-band]': 'band()' },
})
export class CardLens {
  readonly shot = input.required<Shot>();

  private readonly frame = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly posed = viewChild.required<ElementRef<HTMLElement>>('posed');
  private detail: Point = { x: 0, y: 0 };
  private detailOf = '';
  private drawn = '';
  /** The copies of the card itself that fade out over it. */
  private readonly leaving = new Set<HTMLElement>();

  protected readonly band = computed<string>(() => `${sharpBandOf(this.shot()).angle}deg`);
  protected readonly layers = computed<readonly Layer[]>(() => {
    const { at } = sharpBandOf(this.shot());
    const share = (value: number): string => `${value * 100}%`;
    return LAYERS.map(({ radius, clear, whole }) => ({
      radius,
      wholeBefore: share(at - whole),
      clearBefore: share(at - clear),
      clearAfter: share(at + clear),
      wholeAfter: share(at + whole),
    }));
  });

  /** For every frame of a scroll: it writes the styles itself and draws the same view only once. */
  show(view: LensView): void {
    if (view.width === 0) return;
    const key = Object.values(view).join(' ');
    if (key === this.drawn) return;
    this.drawn = key;
    const card = this.posed().nativeElement;
    this.frame.classList.toggle('real', view.morph >= 1);
    if (view.morph >= 1) {
      for (const { style } of [card, ...this.leaving]) {
        style.transformOrigin = 'top center';
        style.transform = view.whole === 1 ? '' : `scale(${view.whole.toFixed(4)})`;
      }
      return;
    }
    // Left there, they would be a whole card over a tile.
    for (const copy of this.leaving) copy.remove();
    this.leaving.clear();
    const { style } = card;
    const pose = poseOf(this.shot(), view, this.detailIn(view));
    const properties = {
      '--lens-w': px(pose.width),
      '--lens-h': px(pose.height),
      '--lens-side': px((view.width - pose.width) / 2),
      '--lens-bottom': px(view.height - pose.height),
      '--lens-r': px(pose.radius),
      '--lens-blur': pose.blur.toFixed(4),
      '--lens-away': pose.away.toFixed(4),
    };
    for (const [name, value] of Object.entries(properties)) {
      this.frame.style.setProperty(name, value);
    }
    style.transformOrigin = pose.origin;
    style.transform = pose.transform;
  }

  /**
   * Makes `change` in the card it holds, and fades out over it what it drew before, in `ms`, which
   * the styles of what it holds may read as `--dissolve`.
   */
  dissolve(change: () => void, ms = DISSOLVE_MS): void {
    // Its animations do not move on: the copies would pile up.
    if (document.hidden) {
      change();
      return;
    }
    this.frame.style.setProperty('--dissolve', `${ms}ms`);
    const card = this.posed().nativeElement;
    const before = card.cloneNode(true) as HTMLElement;
    before.classList.add('before');
    card.after(before);
    copyState(card, before);
    // A copy starts the entrances of its pieces again.
    for (const entrance of before.getAnimations({ subtree: true })) entrance.cancel();
    if (this.frame.classList.contains('real')) this.leaving.add(before);
    change();
    const gone = (): void => {
      before.remove();
      this.leaving.delete(before);
    };
    const fade = before.animate({ opacity: [1, 0] }, { duration: ms, easing: 'ease-in-out' });
    fade.finished.then(gone, gone);
  }

  // By layout alone, which the card's pose does not change.
  private detailIn({ width, height }: LensView): Point {
    const box = `${width}x${height}`;
    if (box === this.detailOf) return this.detail;
    this.detailOf = box;
    const card = this.posed().nativeElement;
    const found = [...card.querySelectorAll<HTMLElement>(this.shot().focus)].find(
      (element) => element.offsetParent !== null,
    );
    let x = (found?.offsetWidth ?? 0) / 2;
    let y = (found?.offsetHeight ?? 0) / 2;
    let at = found ?? null;
    while (at !== null && at !== card) {
      x += at.offsetLeft;
      y += at.offsetTop;
      at = at.offsetParent as HTMLElement | null;
    }
    this.detail = { x, y };
    return this.detail;
  }
}

/** A copy of an element starts with nothing scrolled, and each select at its first choice. */
function copyState(element: Element, copy: Element): void {
  const copies = copy.querySelectorAll('*');
  for (const [place, original] of element.querySelectorAll('*').entries()) {
    const copied = copies.item(place);
    copied.scrollTop = original.scrollTop;
    if (original instanceof HTMLSelectElement) {
      (copied as HTMLSelectElement).selectedIndex = original.selectedIndex;
    }
  }
}
