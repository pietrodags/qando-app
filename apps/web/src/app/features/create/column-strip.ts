import { type Signal, Directive, computed, inject, input, output, signal } from '@angular/core';
import { ElementRef } from '@angular/core';
import { screenMatches } from '../../shared/ui/screen-matches';
import { SideSlide } from '../../shared/ui/side-slide';

/** The tablet breakpoint (`$tablet` in `_breakpoints.scss`). */
const WIDE_QUERY = '(min-width: 650px)';

/**
 * Below the narrowest width a page is laid out for, two columns of their usual width: a screen
 * that narrow is mostly one whose person made everything larger to read it better.
 */
const NARROWEST_QUERY = '(max-width: 319.98px)';

/**
 * A mouse on a screen too narrow for three columns and the chevrons beside them (`ColumnArrow`),
 * which take room only for a mouse: three would leave a column too narrow for what it holds (the
 * question of its trash).
 */
const NARROW_MOUSE_QUERY = '(max-width: 419.98px) and (hover: hover) and (pointer: fine)';

/** A finger has passed a column once it has gone more than this part of the way to it. */
const PASSED = 0.25;

/** Must be called in an injection context. */
export function columnsOnScreen(): Signal<number> {
  const wide = screenMatches(WIDE_QUERY);
  const narrowest = screenMatches(NARROWEST_QUERY);
  const narrowMouse = screenMatches(NARROW_MOUSE_QUERY);
  return computed<number>(() => {
    if (wide()) return 4;
    return narrowest() || narrowMouse() ? 2 : 3;
  });
}

/**
 * The window on a step's row of columns (`_column-step.scss`): the columns inside its element are
 * `.column`, and the step's template gives their row `moved`, as `--first`, and `withFinger`, as
 * the class `with-finger`.
 */
@Directive({
  selector: '[appColumnStrip]',
  exportAs: 'appColumnStrip',
  hostDirectives: [SideSlide],
})
export class ColumnStrip {
  /** The place of the first column on screen among them all, from 0. */
  readonly first = input.required<number>();
  /** How many places the first column on screen can take: 1 when every column fits. */
  readonly places = input.required<number>();
  /** A finger lifted: the place of the column it brought first on screen, maybe past the ends. */
  readonly asked = output<number>();

  private readonly brought = signal<number | null>(null);
  readonly withFinger = computed<boolean>(() => this.brought() !== null);
  /** In columns, a part of one too while a finger slides. */
  readonly moved = computed<number>(() =>
    Math.min(Math.max(this.first() + (this.brought() ?? 0), 0), this.places() - 1),
  );

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const slide = inject(SideSlide);
    slide.sliding.subscribe((by) => {
      this.brought.set(-by / this.stride());
    });
    slide.slid.subscribe(({ by }) => {
      const passed = Math.ceil(Math.abs(by) / this.stride() - PASSED) * Math.sign(by);
      this.brought.set(null);
      this.asked.emit(this.first() - passed);
    });
  }

  private stride(): number {
    const [first, second] = this.host.querySelectorAll('.column');
    // No second column to slide to: a slide of any length brings none.
    if (!first || !second) return Infinity;
    return second.getBoundingClientRect().left - first.getBoundingClientRect().left;
  }
}
