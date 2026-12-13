import { HttpErrorResponse } from '@angular/common/http';
import { computed, type Signal } from '@angular/core';
import { rateLimitedSchema } from '@qando/contracts';
import { secondsUntil } from './wait';

export type RequestFailure =
  { readonly kind: 'failed' } | { readonly kind: 'limited'; readonly seconds: number };

/**
 * The failure a page shows for the error a request rejected or a resource failed with (null or
 * undefined: none). A rate limit counts its `Retry-After` seconds down and stays `limited` at 0; a
 * new error starts again. Must run in an injection context, whose end stops the count.
 */
export function requestFailure(error: () => unknown): Signal<RequestFailure | null> {
  const reported = computed<Reported | null>(() => {
    const current = error();
    if (current === null || current === undefined) return null;
    const seconds = retryAfter(current);
    return seconds === null
      ? { kind: 'failed' }
      : { kind: 'limited', until: Date.now() + seconds * 1000 };
  });
  const seconds = secondsUntil(() => {
    const shown = reported();
    return shown?.kind === 'limited' ? shown.until : null;
  });

  return computed<RequestFailure | null>(() => {
    const shown = reported();
    return shown?.kind === 'limited' ? { kind: 'limited', seconds: seconds() } : shown;
  });
}

type Reported = { readonly kind: 'failed' } | { readonly kind: 'limited'; readonly until: number };

export function waiting(failure: RequestFailure | null): boolean {
  return failure?.kind === 'limited' && failure.seconds > 0;
}

/**
 * The failure as a page tells it: null for a limit whose wait is over, of which it tells nothing.
 */
export function told(failure: RequestFailure | null): RequestFailure | null {
  return failure?.kind === 'failed' || waiting(failure) ? failure : null;
}

function retryAfter(error: unknown): number | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 429) return null;
  if (!rateLimitedSchema.safeParse(error.error).success) return null;
  // A missing header reads 0, refused like any value that is not a whole number of seconds.
  const seconds = Number(error.headers.get('Retry-After'));
  return Number.isInteger(seconds) && seconds >= 1 ? seconds : null;
}
