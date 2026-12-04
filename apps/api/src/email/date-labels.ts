import type { ProposedOption } from '@qando/domain';
import type { Line } from './render-email.js';

// A date-only ISO string is a calendar value: it is named as written, in UTC.
const names = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('es', { ...options, timeZone: 'UTC' });
  return (date: string) => format.format(Date.parse(date));
};
const weekday = names({ weekday: 'long' });
const month = names({ month: 'long' });
const weekdayShort = names({ weekday: 'short' });
const monthShort = names({ month: 'short' });

const titled = (name: string) => name.charAt(0).toLocaleUpperCase('es') + name.slice(1);
const dayOf = (date: string) => String(Number(date.slice(8)));

/** "09:30" → "9:30". */
const clock = (time: string) => `${String(Number(time.slice(0, 2)))}:${time.slice(3)}`;

/** "Sáb 11 Jul". */
const shortDate = (date: string) =>
  `${titled(weekdayShort(date))} ${dayOf(date)} ${titled(monthShort(date))}`;

/** An option as the results page's chart names it. */
export function shortOptionLabel({ dates, time }: ProposedOption): string {
  if (dates.kind === 'range') {
    const { start, end } = dates;
    if (start.slice(0, 7) !== end.slice(0, 7)) return `${shortDate(start)} → ${shortDate(end)}`;
    // One month: "Sáb 18 → Dom 19 Jul".
    return `${titled(weekdayShort(start))} ${dayOf(start)} → ${shortDate(end)}`;
  }
  const date = shortDate(dates.date);
  if (time === null) return date;
  if (time.kind === 'single') return `${date} · ${clock(time.at)}`;
  return `${date} · ${clock(time.start)} → ${clock(time.end)}`;
}

/** "sábado 11 de julio", its day and month in bold. */
const longDate = (date: string): Line => [
  { strong: `${weekday(date)} ${dayOf(date)}` },
  ' de ',
  { strong: month(date) },
];

/**
 * An option as the results page writes its winning dates: the dates and times in bold, the words
 * that connect them plain.
 */
export function longOptionLabel({ dates, time }: ProposedOption): Line {
  if (dates.kind === 'range') {
    const { start, end } = dates;
    if (start.slice(0, 7) !== end.slice(0, 7)) {
      return ['del ', ...longDate(start), ' al ', ...longDate(end)];
    }
    // One month: "del sábado 18 al domingo 19 de julio".
    return ['del ', { strong: `${weekday(start)} ${dayOf(start)}` }, ' al ', ...longDate(end)];
  }
  const date = longDate(dates.date);
  if (time === null) return date;
  if (time.kind === 'single') return [...date, ', a las ', { strong: clock(time.at) }];
  return [...date, ', de ', { strong: clock(time.start) }, ' a ', { strong: clock(time.end) }];
}

/** "miércoles 1 de julio de 2026". */
export function dayLabel(date: string): string {
  return `${weekday(date)} ${dayOf(date)} de ${month(date)} de ${date.slice(0, 4)}`;
}

/** `America/New_York` → "New York". */
export function zoneCity(timeZone: string): string {
  return (timeZone.split('/').pop() ?? timeZone).replaceAll('_', ' ');
}
