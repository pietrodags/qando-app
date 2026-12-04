import { closingInstant, currentState, type StoredEventState } from './event-state.js';
import { localDate } from './local-date.js';
import { latestOptionDate } from './options.js';

export type DeadlineProblem =
  { readonly code: 'DEADLINE_PAST' } | { readonly code: 'DEADLINE_TOO_FAR' };

export interface Closing {
  readonly state: 'open' | 'closed';
  /** Calendar date, `YYYY-MM-DD`: what the pages say voting closes or closed on. */
  readonly deadline: string;
  readonly closesAt: Date;
}

/** Both as `YYYY-MM-DD`. A deadline of today is valid: voting closes at its end. */
export function deadlineProblem(deadline: string, today: string): DeadlineProblem | undefined {
  if (deadline < today) return { code: 'DEADLINE_PAST' };
  if (deadline > latestOptionDate(today)) return { code: 'DEADLINE_TOO_FAR' };
  return undefined;
}

/**
 * The closing of a deadline its organizer chooses at `now`: voting is open until the end of that
 * day in `timeZone`, also when it had closed already (it reopens).
 */
export function deadlineClosing(
  deadline: string,
  timeZone: string,
  now: Date,
):
  | { readonly ok: true; readonly closing: Closing }
  | { readonly ok: false; readonly problem: DeadlineProblem } {
  const problem = deadlineProblem(deadline, localDate(now, timeZone));
  if (problem) return { ok: false, problem };
  return {
    ok: true,
    closing: { state: 'open', deadline, closesAt: closingInstant(deadline, timeZone) },
  };
}

/**
 * The closing of voting closed by its organizer at `now`: the deadline becomes today, the original
 * one is not kept. Undefined once voting has closed: that closing stays.
 */
export function closingNow(
  event: StoredEventState & { readonly timeZone: string },
  now: Date,
): Closing | undefined {
  if (currentState(event, now) !== 'open') return undefined;
  return { state: 'closed', deadline: localDate(now, event.timeZone), closesAt: now };
}
