import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { MAX_OPTIONS } from '@qando/domain';
import { type DateSelection, optionCount } from './date-selection';

const COUNTED_FROM = 50;

/** Whether the `OptionCounter` of these dates says something. */
export function isCounting(selection: DateSelection): boolean {
  return optionCount(selection) >= COUNTED_FROM;
}

/**
 * A status always on the page, empty until the options are near the most, so that screen readers
 * hear its text when it comes. While it says something its host has the class `counting`, for the
 * step to give it room.
 */
@Component({
  selector: 'app-option-counter',
  imports: [TranslocoPipe],
  styleUrl: './option-counter.scss',
  host: { role: 'status', '[class.counting]': 'counted() !== null' },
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
    isCounting(this.selection()) ? this.options() : null,
  );
  protected readonly full = computed<boolean>(() => this.options() >= MAX_OPTIONS);
}
