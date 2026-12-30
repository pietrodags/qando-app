import { daysFrom } from '../create/days-from';
import { addMonths, monthOf } from '../create/month-grid';
import { today } from '../create/today';

/** The month the demos are about: the next one, all of it to come. */
export function demoMonth(): string {
  return addMonths(monthOf(today()), 1);
}

/** Both from 0: a day of the month's first whole weeks, which begin on a Monday. */
export function dayOf(month: string, week: number, weekday: number): string {
  const first = `${month}-01`;
  const monday = (8 - new Date(first).getUTCDay()) % 7;
  return daysFrom(first, monday + week * 7 + weekday);
}

/** Another day of the same month for a deadline, and the days around both, to choose it from. */
export function otherDeadline(deadline: string): {
  readonly deadline: string;
  readonly offered: readonly number[];
} {
  const month = monthOf(deadline);
  const day = Number(deadline.slice(8));
  const last = Number(daysFrom(`${addMonths(month, 1)}-01`, -1).slice(8));
  const from = Math.max(1, Math.min(day - 1, last - 4));
  return {
    deadline: daysFrom(deadline, day + 2 > last ? -2 : 2),
    offered: Array.from({ length: 5 }, (_, index) => from + index),
  };
}
