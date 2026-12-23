import { Component, computed, input, linkedSignal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { type RequestFailure, told, waiting } from '../../core/api/request-failure';
import { Unfold } from './motion';

/**
 * Screen readers hear it once, with the seconds it starts with; the count shown goes down hidden
 * from them, since a change inside an alert (or an alertdialog holding it) is read again. The page
 * styles it through its own class on the element, which stays on the page while there is nothing to
 * say: what it says unfolds and folds inside it, with the room over it that the page gives as
 * `--failure-notice-room` (none by default).
 */
@Component({
  selector: 'app-failure-notice',
  imports: [TranslocoPipe, Unfold],
  styleUrl: './failure-notice.scss',
  template: `
    <p *appUnfold="shown() as shown">
      @if (shown.kind === 'failed') {
        <span role="alert">{{ shown.key | transloco }}</span>
      } @else {
        <span role="alert">
          {{ limitedKey() | transloco }}
          <span class="visually-hidden">{{ waitKey() | transloco: wait(shown.firstSeconds) }}</span>
        </span>
        <span aria-hidden="true">{{ waitKey() | transloco: wait(shown.seconds) }}</span>
      }
    </p>
  `,
})
export class FailureNotice {
  readonly failure = input.required<RequestFailure | null>();
  readonly failedKey = input.required<string>();
  readonly waitKey = input.required<string>();
  /** The catalogue key of what the limit is; by default, too many visits from the network. */
  readonly limitedKey = input('common.rateLimited.message');

  protected wait(seconds: number): WaitParams {
    return {
      seconds,
      minutes: Math.ceil(seconds / 60),
      unit: seconds >= 60 ? 'minutes' : 'seconds',
    };
  }

  protected readonly shown = computed<Shown | null>(() => {
    // Read on every change of the failure, even while nothing shows, so the end of a count is
    // seen and the next limit starts with its own seconds.
    const firstSeconds = this.firstSeconds();
    const failure = told(this.failure());
    if (failure === null) return null;
    if (failure.kind === 'failed') return { ...failure, key: this.failedKey() };
    return { ...failure, firstSeconds };
  });

  /** The seconds the limit shown started with: kept while it counts down, taken anew after it. */
  private readonly firstSeconds = linkedSignal<RequestFailure | null, number>({
    source: this.failure,
    computation: (failure, previous) => {
      if (failure?.kind !== 'limited') return 0;
      return previous !== undefined && waiting(previous.source) ? previous.value : failure.seconds;
    },
  });
}

type Shown =
  | { readonly kind: 'failed'; readonly key: string }
  | { readonly kind: 'limited'; readonly seconds: number; readonly firstSeconds: number };

interface WaitParams {
  readonly seconds: number;
  readonly minutes: number;
  readonly unit: 'minutes' | 'seconds';
}
