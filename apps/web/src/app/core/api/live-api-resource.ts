import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, DestroyRef, effect, inject, untracked, type ResourceRef } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import {
  successBodyOf,
  urlOf,
  type Endpoint,
  type ParamsOf,
  type SuccessBody,
} from '@qando/contracts';
import { catchError, map, of, tap, throwError, timeout } from 'rxjs';

type GetEndpoint = Endpoint & { readonly method: 'get' };

/** A read again unanswered for this long is given up, as a failure on the way. */
const GIVE_UP_AFTER_MS = 10_000;

/** How a `liveApiResource` reads again. */
export interface LiveReading {
  /** The time between two reads while the page is in sight. */
  readonly everyMs: number;
  /**
   * While true nothing is read again, and an answer already on its way changes nothing; as it
   * turns false, it reads at once.
   */
  readonly paused: () => boolean;
}

/**
 * Reads a GET endpoint of the contract as `apiResource` does, and reads it again on its own every
 * `everyMs` while the page is in sight and it is not paused, and at once as the page comes back
 * into sight or it goes on again.
 *
 * Only a value on screen is read again: while the first read of its parameters is on its way or
 * has failed, nothing is (the page offers to retry). A read again that fails on the way (no
 * answer, none within 10 seconds, a server error, an answer outside the contract, too many
 * requests) keeps the value on screen, and the next read waits the time the answer asked
 * (`Retry-After`, in seconds or as a date), if it asked. A
 * refusal of the request (any other 4xx answer, as a cancelled event's) becomes the resource's
 * error, as on arrival. An answer equal to the value on screen changes nothing.
 *
 * Must run in an injection context; it stops reading when that context is destroyed.
 */
export function liveApiResource<E extends GetEndpoint>(
  endpoint: E,
  params: () => ParamsOf<E>,
  { everyMs, paused }: LiveReading,
): ResourceRef<SuccessBody<E> | undefined> {
  const http = inject(HttpClient);
  const document = inject(DOCUMENT);
  /** The value on screen and the address it was read from. */
  let shown: { readonly url: string; readonly value: SuccessBody<E> } | undefined;
  /** When the API may be asked again, after it asked to wait. */
  let restUntil = 0;

  const live = rxResource({
    params: () => urlOf(endpoint, params()),
    stream: ({ params: url }) => {
      // Another link's value, or one shown before another link was opened, is never kept, nor
      // the wait another link's answer asked.
      if (shown?.url !== url) {
        shown = undefined;
        restUntil = 0;
      }
      const reading = http.get(url);
      return (shown === undefined ? reading : reading.pipe(timeout(GIVE_UP_AFTER_MS))).pipe(
        map((body) => successBodyOf(endpoint, body)),
        // Paused while it was on its way: what is on screen stays until the person goes on.
        map((value) => (shown !== undefined && untracked(paused) ? shown.value : value)),
        tap((value) => (shown = { url, value })),
        catchError((error: unknown) => {
          // Paused while it was on its way, even a refusal waits for the person to go on.
          if (shown === undefined || (refused(error) && !untracked(paused))) {
            shown = undefined;
            return throwError(() => error);
          }
          restUntil = Date.now() + waitAskedMs(error);
          return of(shown.value);
        }),
      );
    },
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });

  let turn: ReturnType<typeof setTimeout> | undefined;
  const next = (ms: number): void => {
    clearTimeout(turn);
    turn = setTimeout(readAgain, ms);
  };
  function readAgain(): void {
    // Out of sight or paused, no turn is left: coming back or going on reads again.
    if (document.visibilityState === 'hidden' || paused()) return;
    const resting = restUntil - Date.now();
    if (resting > 0) {
      // Looked at again each turn: a browser's timer cannot hold a wait of weeks.
      next(Math.min(resting, everyMs));
      return;
    }
    if (live.status() === 'resolved') live.reload();
    next(everyMs);
  }

  document.addEventListener('visibilitychange', readAgain);
  // Starts the turns, and reads at once each time it goes on again.
  effect(() => {
    if (!paused()) untracked(readAgain);
  });
  inject(DestroyRef).onDestroy(() => {
    clearTimeout(turn);
    document.removeEventListener('visibilitychange', readAgain);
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

/**
 * The milliseconds an answer asks to wait before the next request (`Retry-After`, in seconds or
 * as a date): none when it asks nothing, not a number when it cannot be read, which waits
 * nothing either.
 */
function waitAskedMs(error: unknown): number {
  if (!(error instanceof HttpErrorResponse)) return 0;
  const asked = error.headers.get('Retry-After');
  if (asked === null) return 0;
  const seconds = Number(asked);
  return Number.isNaN(seconds) ? Date.parse(asked) - Date.now() : seconds * 1000;
}
