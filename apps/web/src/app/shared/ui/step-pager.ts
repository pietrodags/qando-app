import { Component, computed, input, model, output } from '@angular/core';

// Heroicons outline.
const ARROW_LEFT = 'M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18';
const CHEVRON_LEFT = 'M15.75 19.5 8.25 12l7.5-7.5';
const ARROW_RIGHT = 'M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3';
const CHEVRON_RIGHT = 'm8.25 4.5 7.5 7.5-7.5 7.5';
const CHECK = 'm4.5 12.75 6 6 9-13.5';

/**
 * How a step that ends the steps ends: its arrow forward is a tick named `label`, with a spinner in
 * its place while what it set going is under way (`busy`).
 */
export interface StepFinish {
  readonly label: string;
  readonly busy: boolean;
}

export interface PageTurning {
  /** The name of the first arrow on any page after the first. */
  readonly previous: string;
  /** The name of the second arrow on any page before the last. */
  readonly next: string;
}

interface Arrow {
  readonly label: string;
  readonly icon: string;
}

@Component({
  selector: 'app-step-pager',
  styleUrl: './step-pager.scss',
  templateUrl: './step-pager.html',
})
export class StepPager {
  /** The page on screen, from 0. */
  readonly page = model.required<number>();
  readonly pages = input.required<number>();
  /** The name of the first arrow where it leaves the step. */
  readonly backLabel = input.required<string>();
  /**
   * With it the arrows turn the pages, and leave the step only from the first and the last page;
   * without it something else turns them, and the arrows leave the step from any page.
   */
  readonly turning = input<PageTurning | null>(null);
  /** The name of the second arrow where it leaves the step. */
  readonly forwardLabel = input.required<string>();
  readonly forwardIcon = input<'arrow' | 'check'>('arrow');
  /** What leaving the step forward set going is under way: neither arrow acts. */
  readonly busy = input(false);
  /** The first arrow was pressed where it leaves the step. */
  readonly back = output();
  /** The second arrow was pressed where it leaves the step. */
  readonly forward = output();

  protected readonly several = computed<boolean>(() => this.pages() > 1);
  protected readonly onLast = computed<boolean>(() => this.page() >= this.pages() - 1);
  /** Each arrow's name where it turns a page; `null` where it leaves the step. */
  private readonly turns = computed<{
    readonly back: string | null;
    readonly forward: string | null;
  }>(() => {
    const turning = this.turning();
    return {
      back: turning !== null && this.page() > 0 ? turning.previous : null,
      forward: turning !== null && !this.onLast() ? turning.next : null,
    };
  });

  protected readonly first = computed<Arrow>(() => {
    const previous = this.turns().back;
    return previous === null
      ? { label: this.backLabel(), icon: ARROW_LEFT }
      : { label: previous, icon: CHEVRON_LEFT };
  });
  protected readonly second = computed<Arrow>(() => {
    const next = this.turns().forward;
    if (next !== null) return { label: next, icon: CHEVRON_RIGHT };
    return {
      label: this.forwardLabel(),
      icon: this.forwardIcon() === 'check' ? CHECK : ARROW_RIGHT,
    };
  });

  protected goBack(): void {
    // Off while busy: only the second arrow can be pressed then.
    if (this.turns().back === null) this.back.emit();
    else this.page.update((page) => page - 1);
  }

  protected goForward(): void {
    // Not turned off while busy, as the first arrow is: it keeps the focus.
    if (this.busy()) return;
    if (this.turns().forward === null) this.forward.emit();
    else this.page.update((page) => page + 1);
  }
}
