import type { Option } from '@qando/contracts/public-events';

/**
 * `2026-07-01` → "1 de julio de 2026": a date-only ISO string is read as UTC; an instant
 * (`2026-11-30T23:30:00Z`) is named by its day in `timeZone` ("1 de diciembre de 2026" in Madrid).
 */
export function longDate(isoDate: string, locale: string, timeZone = 'UTC'): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(Date.parse(isoDate));
}

/** `2026-11-22T09:14:00Z` in Madrid → "10:14". */
export function clockAt(instant: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(Date.parse(instant));
}

/** `2026-07-10` → "viernes 10 de julio de 2026". */
export function fullDate(isoDate: string, locale: string): string {
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  return `${weekday.format(Date.parse(isoDate))} ${longDate(isoDate, locale)}`;
}

/** `09:30` → "9:30". */
export function clockLabel(time: string): string {
  return `${String(Number(time.slice(0, 2)))}:${time.slice(3)}`;
}

/**
 * `America/New_York` → "New York"; `null` when the browser is in that zone and the times need no
 * notice.
 */
export function zoneCity(timeZone: string): string | null {
  if (timeZone === Intl.DateTimeFormat().resolvedOptions().timeZone) return null;
  return (timeZone.split('/').pop() ?? timeZone).replaceAll('_', ' ');
}

export function capitalised(name: string, locale: string): string {
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

export type Translate = (key: string, params: Record<string, string>) => string;

/** "viernes 10 de julio de 2026, 20:00 a 22:00". */
export function optionInFull(
  { dates, time }: Option,
  locale: string,
  translate: Translate,
): string {
  const span = (start: string, end: string) => translate('vote.times.span', { start, end });
  const date =
    dates.kind === 'single'
      ? fullDate(dates.date, locale)
      : span(fullDate(dates.start, locale), fullDate(dates.end, locale));
  if (time === null) return date;
  const at =
    time.kind === 'single'
      ? clockLabel(time.at)
      : span(clockLabel(time.start), clockLabel(time.end));
  return translate('vote.confirmed.dateAndTime', { date, time: at });
}
