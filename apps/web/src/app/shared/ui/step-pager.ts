import { Component, computed, input, model, output } from '@angular/core';
import { HoldRepeat } from './hold-repeat';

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

/** How the arrows turn the pages of a step that turns them with its arrows. */
export interface PageTurning {
  /** The name of the first arrow on any page after the first. */
  readonly previous: string;
  /** The name of the second arrow on any page before the last. */
  readonly next: string;
  /** Whether an arrow held down goes on turning pages. */
  readonly held?: boolean;
}

/** One of the two round arrows as it is now: its name and its drawing. */
interface Arrow {
  readonly label: string;
  readonly icon: string;
}

/**
 * The two round arrows that end a step whose content comes in pages. Between them, with several
 * pages, the place among them ("2 / 3"), marked on the last. A step that turns its pages with
 * these arrows says how (`turning`): they turn the pages, and only from the first and the last
 * page do they leave the step, back or forward. A step whose pages something else turns leaves
 * it out: its arrows leave the step from any page. Each arrow is named and drawn after what it
 * does next: a chevron turns a page; an arrow, or a tick when the step is the last one, leaves
 * the step. The step holds the page, to show it, and gives the names.
 *
 * A step whose pages are short to turn asks for arrows that are `held`: a page turns as soon as
 * an arrow is pressed and another at each repeat while it stays down (`HoldRepeat`). The hold
 * stops at the first or the last page; leaving the step always takes a press of its own, which
 * acts when it ends.
 *
 * While what the second arrow set going on the last page is under way (`busy`), neither arrow
 * acts: the first is off, and the second keeps its name and its focus with a spinner in place of
 * its drawing.
 */
@Component({
  selector: 'app-step-pager',
  imports: [HoldRepeat],
  styleUrl: './step-pager.scss',
  templateUrl: './step-pager.html',
})
export class StepPager {
  /** The page on screen, from 0. */
  readonly page = model.required<number>();
  /** How many pages the step has. */
  readonly pages = input.required<number>();
  /** The name of the first arrow where it leaves the step. */
  readonly backLabel = input.required<string>();
  /** How the arrows turn the pages; without it, something else turns them. */
  readonly turning = input<PageTurning | null>(null);
  /** The name of the second arrow where it leaves the step. */
  readonly forwardLabel = input.required<string>();
  /** What the second arrow shows where it leaves the step: an arrow, or a tick when it ends the steps. */
  readonly forwardIcon = input<'arrow' | 'check'>('arrow');
  /** What leaving the step forward set going is under way. */
  readonly busy = input(false);
  /** The first arrow was pressed where it leaves the step. */
  readonly back = output();
  /** The second arrow was pressed where it leaves the step. */
  readonly forward = output();

  protected readonly several = computed<boolean>(() => this.pages() > 1);
  protected readonly onLast = computed<boolean>(() => this.page() >= this.pages() - 1);
  /** How the arrows turn the pages from the page on screen: each one's name, or `null` where it leaves the step. */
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

  /**
   * Whether each arrow turns a page, and so acts while held. Functions, for `HoldRepeat` to ask
   * as the pages turn: the answer drawn last may be a page behind.
   */
  protected readonly turnsBack: () => boolean = () => this.held() && this.turns().back !== null;
  protected readonly turnsForward: () => boolean = () =>
    this.held() && this.turns().forward !== null;

  protected goBack(): void {
    // Off while busy: only the second arrow can be pressed then.
    if (this.turns().back === null) this.back.emit();
    else this.page.update((page) => page - 1);
  }

  protected goForward(): void {
    if (this.busy()) return;
    if (this.turns().forward === null) this.forward.emit();
    else this.page.update((page) => page + 1);
  }

  private held(): boolean {
    return this.turning()?.held === true;
  }
}
