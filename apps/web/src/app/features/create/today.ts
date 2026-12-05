import { localDate } from '@qando/domain';

/** Today as `YYYY-MM-DD`. */
export function today(timeZone?: string): string {
  return localDate(new Date(), timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
}
