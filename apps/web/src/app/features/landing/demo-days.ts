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
