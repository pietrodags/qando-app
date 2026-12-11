import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { MAX_OPTIONS } from '@qando/domain';
import { type DateSelection, optionCount } from './date-selection';

const COUNTED_FROM = 50;

/**
 * A status always on the page, empty until the options are near the most, so that screen readers
 * hear its text when it comes. While it says something it is `counting`, and its host has that
 * class, for the step to give it room.
 */
@Component({
  selector: 'app-option-counter',
  imports: [TranslocoPipe],
  styleUrl: './option-counter.scss',
  host: { role: 'status', '[class.counting]': 'counting()' },
  template: `@if (counted(); as count) {
    <span class="counter" [class.full]="full()">{{
      'create.options' | transloco: { count, max }
    }}</span>
  }`,
})
export class OptionCounter {
  readonly selection = input.required<DateSelection>();

  protected readonly max = MAX_OPTIONS;
  private readonly options = computed<number>(() => optionCount(this.selection()));
  protected readonly counted = computed<number | null>(() =>
    this.options() >= COUNTED_FROM ? this.options() : null,
  );
  readonly counting = computed<boolean>(() => this.counted() !== null);
  protected readonly full = computed<boolean>(() => this.options() >= MAX_OPTIONS);
}
