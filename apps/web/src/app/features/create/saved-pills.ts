import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  type ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  afterRenderEffect,
  contentChild,
  inject,
  input,
  model,
  output,
  viewChild,
  viewChildren,
} from '@angular/core';
import { HoldRepeat } from '../../shared/ui/hold-repeat';
import { Motion } from '../../shared/ui/motion';
import { ScrollFold } from '../../shared/ui/scroll-fold';

const MOST_STACKED = 4;

/** A page may give its pills more fields, for its template to read. */
export interface SavedPill<T> {
  /** Told apart by identity: a page keeps the item of a pill the same while it is saved. */
  readonly item: T;
  /** Already translated: the tip of its "−", and its name for screen readers. */
  readonly removeTitle: string;
  readonly removeName: string;
}

/**
 * What a pill reads is up to the page: the one `<ng-template let-pill>` it gives as content is
 * drawn inside each pill, with the pill.
 */
@Component({
  selector: 'app-saved-pills',
  imports: [HoldRepeat, NgTemplateOutlet, ScrollFold],
  styleUrl: './saved-pills.scss',
  templateUrl: './saved-pills.html',
  host: { '[class.touch]': 'touch()', '[class.stacked]': 'stacked()' },
})
export class SavedPills<T> {
  readonly pills = input.required<readonly SavedPill<T>[]>();
  /** The device has no mouse: a pill is pinned to find its "−". */
  readonly touch = input(false);
  readonly stacked = input(false);
  readonly removable = input(true);
  readonly pinned = model<T | null>(null);
  /** The mouse comes over the pill of an item, or leaves it (`null`). */
  readonly previewed = output<T | null>();
  /** The "−" of an item is pressed: the page deletes it by taking its pill out of `pills`. */
  readonly removed = output<T>();

  protected readonly label =
    contentChild.required<TemplateRef<{ $implicit: SavedPill<T> }>>(TemplateRef);
  protected readonly mostStacked = MOST_STACKED;

  private readonly injector = inject(Injector);
  private readonly motion = inject(Motion);
  private readonly pillButtons = viewChildren<ElementRef<HTMLButtonElement>>('pillButton');
  private readonly drawnPills = viewChildren<ElementRef<HTMLElement>>('drawnPill');
  private readonly fold = viewChild.required(ScrollFold);
  private drawn: readonly T[] | null = null;

  constructor() {
    // In the last phase of the render: by then the list has measured itself with its new pill.
    afterRenderEffect({
      read: () => {
        const items = this.pills().map(({ item }) => item);
        const before = this.drawn;
        this.drawn = items;
        if (before === null) return;
        const joined = items.findIndex((item) => !before.includes(item));
        if (joined === -1) return;
        this.fold().reveal(joined, joined);
        // More, and not another in the place of one, as each step of an edit gives.
        if (items.length <= before.length) return;
        for (const [place, pill] of this.drawnPills().entries()) {
          const item = items[place];
          if (item !== undefined && !before.includes(item)) this.motion.appear(pill.nativeElement);
        }
      },
    });
  }

  /**
   * The focus goes to the pill of an item, once the list is drawn with what the page has just
   * changed: for a page that gives a new item for the one of the pill with the focus, whose pill is
   * then another.
   */
  focus(item: T): void {
    afterNextRender(
      () => {
        const place = this.pills().findIndex((pill) => pill.item === item);
        this.pillButtons()[place]?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected pin(item: T): void {
    this.pinned.update((pinned) => (pinned === item ? null : item));
  }

  protected over(event: PointerEvent, item: T): void {
    if (event.pointerType !== 'touch') this.previewed.emit(item);
  }

  protected remove(item: T): void {
    const place = this.pills().findIndex((pill) => pill.item === item);
    this.removed.emit(item);
    afterNextRender(
      () => {
        // The page kept the item: its "−" is still there, with the focus.
        if (this.pills().some((pill) => pill.item === item)) return;
        const pills = this.pillButtons();
        (pills[place] ?? pills.at(-1))?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
