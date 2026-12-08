import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestHandler } from 'express';

export interface TestClock {
  readonly readRequestClock: RequestHandler;
  readonly now: () => Date;
}

/**
 * The clock of the acceptance tests: each request may name the time the API reads with
 * `X-Test-Now: <UTC instant>`, so scenarios running at once in parallel workers each keep their
 * own day without touching the system clock. Mounted only when the API starts under
 * `QANDO_TEST_CLOCK=on` (`main.ts`); a deployed API never reads the header.
 */
export function testClock(realNow: () => Date): TestClock {
  const requestTime = new AsyncLocalStorage<Date>();
  return {
    readRequestClock: (request, response, next) => {
      const header = request.get('X-Test-Now');
      if (header === undefined) {
        next();
        return;
      }
      // Only a UTC instant exactly as `Date.toISOString()` writes it: nothing left to interpret.
      const time = new Date(header);
      if (Number.isNaN(time.getTime()) || time.toISOString() !== header) {
        response.status(400).type('text/plain').send(`X-Test-Now is not a UTC instant: ${header}`);
        return;
      }
      requestTime.run(time, next);
    },
    now: () => requestTime.getStore() ?? realNow(),
  };
}
