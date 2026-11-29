import { Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Arrival } from './arrival';

/** A spinner and a message while a page waits for its data. */
@Component({
  selector: 'app-loading-state',
  imports: [Arrival, TranslocoPipe],
  styleUrl: './loading-state.scss',
  template: `
    <div class="loading" appArrival>
      <span class="spinner" aria-hidden="true"></span>
      <p class="message" role="status">{{ message() ?? ('common.loading' | transloco) }}</p>
    </div>
  `,
})
export class LoadingState {
  /** Already translated; "Cargando…" when not given. */
  readonly message = input<string>();
}
