import { Component, computed, input, model } from '@angular/core';
import { HoldRepeat } from '../../shared/ui/hold-repeat';

// Heroicons outline.
const CHEVRON_LEFT = 'M15.75 19.5 8.25 12l7.5-7.5';
const CHEVRON_RIGHT = 'm8.25 4.5 7.5 7.5-7.5 7.5';

/** At the end of its way it is `aria-disabled`, not `disabled`: it keeps the focus. */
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
  readonly way = input.required<'back' | 'forward'>();
  /** The place of the first column on screen among them all, from 0. */
  readonly place = model.required<number>();
  /** How many places the first column on screen can take: 1 when every column fits. */
  readonly places = input.required<number>();
  readonly label = input.required<string>();

  protected readonly icon = computed<string>(() =>
    this.way() === 'back' ? CHEVRON_LEFT : CHEVRON_RIGHT,
  );
  protected readonly atEnd = computed<boolean>(() =>
    this.way() === 'back' ? this.place() <= 0 : this.place() >= this.places() - 1,
  );
  protected readonly moves: () => boolean = () => !this.atEnd();

  protected move(): void {
    if (this.atEnd()) return;
    this.place.update((place) => place + (this.way() === 'back' ? -1 : 1));
  }
}
