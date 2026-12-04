import { Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Arrival } from './arrival';

/**
 * Straight on the drawing behind the page, where words on its waves would not read: only the
 * spinner is seen.
 */
@Component({
  selector: 'app-loading-state',
  imports: [Arrival, TranslocoPipe],
  styleUrl: './loading-state.scss',
  template: `
    <div class="loading" appArrival>
      <span class="spinner" aria-hidden="true"></span>
      <p class="visually-hidden" role="status">{{ message() ?? ('common.loading' | transloco) }}</p>
    </div>
  `,
})
export class LoadingState {
  /** Already translated; for screen readers only. */
  readonly message = input<string>();
}
