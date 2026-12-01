import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, DestroyRef, inject, type ResourceRef } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  successBodyOf,
  urlOf,
  type Endpoint,
  type ParamsOf,
  type SuccessBody,
} from '@qando/contracts';
import { catchError, map, of, tap, throwError } from 'rxjs';

type GetEndpoint = Endpoint & { readonly method: 'get' };

/**
 * Reads a GET endpoint of the contract as `apiResource` does, and reads it again on its own every
 * `everyMs` while the page is in sight, and at once as the page comes back into sight.
 *
 * Only a value on screen is read again: while the first read is on its way or has failed, nothing
 * is (the page offers to retry). A read again that fails on the way (no answer, a server error,
 * an answer outside the contract, too many requests) keeps the value on screen, and after too
 * many requests the next read waits the seconds the API asked. A refusal of the request (any
 * other 4xx answer, as a cancelled event's) becomes the resource's error, as on arrival. An answer
 * equal to the value on screen changes nothing.
 *
 * Must run in an injection context; it stops reading when that context is destroyed.
 */
export function liveApiResource<E extends GetEndpoint>(
  endpoint: E,
  params: () => ParamsOf<E>,
  everyMs: number,
): ResourceRef<SuccessBody<E> | undefined> {
  const http = inject(HttpClient);
  const document = inject(DOCUMENT);
  /** The value on screen and the address it was read from. */
  let shown: { readonly url: string; readonly value: SuccessBody<E> } | undefined;
  /** When the API may be asked again, after it asked to wait. */
  let restUntil = 0;

  const live = rxResource({
    params: () => urlOf(endpoint, params()),
    stream: ({ params: url }) =>
      http.get(url).pipe(
        map((body) => successBodyOf(endpoint, body)),
        tap((value) => (shown = { url, value })),
        catchError((error: unknown) => {
          if (shown?.url !== url || refused(error)) {
            shown = undefined;
            return throwError(() => error);
          }
          restUntil = Date.now() + waitAsked(error);
          return of(shown.value);
        }),
      ),
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  let turn: ReturnType<typeof setTimeout> | undefined;
  const next = (ms: number): void => {
    clearTimeout(turn);
    turn = setTimeout(readAgain, ms);
  };
  function readAgain(): void {
    if (document.visibilityState === 'hidden') return;
    const resting = restUntil - Date.now();
    if (resting > 0) {
      next(resting);
      return;
    }
    if (live.status() === 'resolved') live.reload();
    next(everyMs);
  }
  const sight = (): void => {
    if (document.visibilityState === 'hidden') clearTimeout(turn);
    else readAgain();
  };

  document.addEventListener('visibilitychange', sight);
  next(everyMs);
  inject(DestroyRef).onDestroy(() => {
    clearTimeout(turn);
    document.removeEventListener('visibilitychange', sight);
  });
  return live;
}

/** An answer that refuses the request itself: reading it again would not change it. */
function refused(error: unknown): boolean {
  return (
    error instanceof HttpErrorResponse &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

/** The milliseconds a "too many requests" answer asks to wait; none for any other failure. */
function waitAsked(error: unknown): number {
  if (!(error instanceof HttpErrorResponse) || error.status !== 429) return 0;
  const seconds = Number(error.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}
