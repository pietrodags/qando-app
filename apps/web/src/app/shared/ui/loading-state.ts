import { Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Arrival } from './arrival';

/**
 * A spinner while a page waits for its data, straight on the drawing behind the page; the message
 * is for screen readers only.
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
  /** Already translated; "Cargando…" when not given. */
  readonly message = input<string>();
}
