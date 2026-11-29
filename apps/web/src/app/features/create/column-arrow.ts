import { Component, computed, input, model } from '@angular/core';
import { HoldRepeat } from '../../shared/ui/hold-repeat';

// Heroicons outline.
const CHEVRON_LEFT = 'M15.75 19.5 8.25 12l7.5-7.5';
const CHEVRON_RIGHT = 'm8.25 4.5 7.5 7.5-7.5 7.5';

/**
 * A chevron beside the columns of the wizard's times and their summary, at the side of its `way`:
 * it moves them a column that way (`place`, among `places`), as soon as it is pressed and on and
 * on while it is held (`HoldRepeat`). At the end of its way it stays, off and faded, and keeps the
 * focus; with every column on screen (a single place) it is not there. Only a mouse sees it: under
 * a finger the columns slide, and the chevron is kept for screen readers, shown to a keyboard that
 * reaches it.
 */
@Component({
  selector: 'app-column-arrow',
  imports: [HoldRepeat],
  styleUrl: './column-arrow.scss',
  template: `
    @if (places() > 1) {
      <button
        type="button"
        class="arrow"
        [attr.aria-label]="label()"
        [attr.aria-disabled]="atEnd() ? 'true' : null"
        (appHoldRepeat)="move()"
        [repeatWhile]="moves"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <path stroke-linecap="round" stroke-linejoin="round" [attr.d]="icon()" />
        </svg>
      </button>
    }
  `,
})
export class ColumnArrow {
  /** The side it stands at, and the way it moves the columns. */
  readonly way = input.required<'back' | 'forward'>();
  /** The place of the first column on screen among them all, from 0. */
  readonly place = model.required<number>();
  /** How many places the first column on screen can take: 1 when every column fits. */
  readonly places = input.required<number>();
  /** Its name: what it shows next. */
  readonly label = input.required<string>();

  protected readonly icon = computed<string>(() =>
    this.way() === 'back' ? CHEVRON_LEFT : CHEVRON_RIGHT,
  );
  /** The columns can go no further its way. */
  protected readonly atEnd = computed<boolean>(() =>
    this.way() === 'back' ? this.place() <= 0 : this.place() >= this.places() - 1,
  );
  /** Whether a press moves the columns, and so a hold goes on: asked as they move. */
  protected readonly moves: () => boolean = () => !this.atEnd();

  protected move(): void {
    if (this.atEnd()) return;
    this.place.update((place) => place + (this.way() === 'back' ? -1 : 1));
  }
}
