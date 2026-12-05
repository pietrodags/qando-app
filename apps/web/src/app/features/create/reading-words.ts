import type { TranslocoService } from '@jsverse/transloco';
import type { DateInterpretation } from '@qando/contracts';
import { daysFrom } from './days-from';
import type { NoticeLine } from './notice-box';
import { type HalfOfDay, type TimeRead, timesLeftOut } from './reading';

type Question = DateInterpretation['questions'][number];

type RangeLeftOut = DateInterpretation['timesLeftOut'][number]['time'];

type Say = (key: string, params?: Record<string, unknown>) => string;

/** "17:00 → 19:00 · tarde" on the button; "de 17:00 a 19:00, tarde" for screen readers. */
export interface AnswerWords {
  readonly shown: string;
  readonly heard: string;
}

/**
 * A question in three pieces, for its days to stand out: "«a las 8» del", "sáb 20 jun", ": ¿mañana
 * o tarde?".
 */
export interface QuestionLine {
  readonly before: string;
  readonly days: string;
  readonly after: string;
  readonly morning: AnswerWords;
  readonly afternoon: AnswerWords;
}

const DAYS_NAMED = 3;

export function noticeLines(
  reading: DateInterpretation,
  answers: readonly HalfOfDay[],
  transloco: TranslocoService,
): readonly NoticeLine[] {
  const { notices, questionsNotAsked } = reading;
  const locale = transloco.getActiveLang();
  const say = sayWith(transloco);
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  const dayOfMonth = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  const ofDays = (dates: readonly string[], key: string, params: object): NoticeLine => ({
    lead: daysNamed(dates, locale) ?? say('dateCount', { count: dates.length }),
    text: say(`notice.${key}`, { ...params, days: dates.length }),
  });

  const midnight = (dates: readonly string[], written: 'weekday' | 'date'): NoticeLine => {
    const [first, ...others] = dates as [string, ...string[]];
    const before = Date.parse(daysFrom(first, -1));
    if (written === 'date' && others.length === 0) {
      return ofDays(dates, 'dayNotWrittenDate', {
        written: dayOfMonth.format(before),
        day: dayNumber(first),
      });
    }
    if (written === 'weekday' && others.every((date) => weekdayOf(date) === weekdayOf(first))) {
      return ofDays(dates, 'dayNotWritten', {
        written: weekday.format(before),
        marked: weekday.format(Date.parse(first)),
      });
    }
    return ofDays(dates, 'dayNotWrittenSeveral', {});
  };

  const told = notices.map((notice): NoticeLine => {
    const { fragment } = notice as { fragment?: string };
    const quoted = fragment === undefined ? '' : say('quoted', { fragment });
    if (!('dates' in notice)) return { lead: null, text: say(`notice.${notice.kind}`, { quoted }) };
    // A time said of no day.
    if (notice.dates.length === 0) return { lead: null, text: say('notice.unclear', { quoted }) };
    return notice.kind === 'dayNotWritten'
      ? midnight(notice.dates, notice.written)
      : ofDays(notice.dates, notice.kind, { quoted });
  });

  const left = timesLeftOut(reading, answers).map(({ time, dates }) => ({
    order: order(dates, time),
    line: ofDays(dates, 'timeNotHeld', { time: rangeSaid(time, say) }),
  }));
  const notAsked = questionsNotAsked.map(({ fragment, dates, morning }) => ({
    order: order(dates, morning),
    line: ofDays(dates, 'questionNotAsked', { fragment }),
  }));
  const unheld = [...left, ...notAsked].sort((one, other) => one.order.localeCompare(other.order));

  return [...told, ...unheld.map(({ line }) => line)];
}

function order(dates: readonly string[], { start, end, nextDay }: RangeLeftOut): string {
  const [first] = [...dates].sort();
  return `${String(first)} ${start} ${nextDay ? 1 : 0} ${end}`;
}

export function questionLines(
  questions: readonly Question[],
  transloco: TranslocoService,
): readonly QuestionLine[] {
  const locale = transloco.getActiveLang();
  const say = sayWith(transloco);
  const answer = (half: HalfOfDay, time: TimeRead): AnswerWords => ({
    shown: say(`question.${half}`, { time: timeSaid(time, 'timeSpan', say) }),
    heard: say(`question.${half}Heard`, { time: timeSaid(time, 'timeRange', say) }),
  });

  return questions.map(({ fragment, dates, morning, afternoon }): QuestionLine => {
    const named = daysNamed(dates, locale);
    return {
      before: say('question.before', { fragment, days: named === null ? 'counted' : 'named' }),
      days: named ?? say('dateCount', { count: dates.length }),
      after: say('question.after'),
      morning: answer('morning', morning),
      afternoon: answer('afternoon', afternoon),
    };
  });
}

function sayWith(transloco: TranslocoService): Say {
  return (key, params = {}) => transloco.translate(`create.reading.${key}`, params);
}

function timeSaid(time: TimeRead, range: 'timeSpan' | 'timeRange', say: Say): string {
  if (time.kind === 'single') return clock(time.at);
  return say(range, { start: clock(time.start), end: clock(time.end) });
}

function rangeSaid(time: RangeLeftOut, say: Say): string {
  return say(time.nextDay ? 'timeRangeNextDay' : 'timeRange', {
    start: clock(time.start),
    end: clock(time.end),
  });
}

/** "sáb 3, 10 y 17 oct": what the days share is said once. */
function daysNamed(dates: readonly string[], locale: string): string | null {
  if (dates.length > DAYS_NAMED) return null;
  const days = [...dates].sort();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const oneWeekday = new Set(days.map(weekdayOf)).size === 1;
  const oneMonth = new Set(days.map((date) => date.slice(0, 7))).size === 1;
  const names = days.map((date, index) => {
    const time = Date.parse(date);
    const before = index === 0 || !oneWeekday ? `${weekday.format(time)} ` : '';
    const after = index === days.length - 1 || !oneMonth ? ` ${month.format(time)}` : '';
    return `${before}${dayNumber(date)}${after}`;
  });
  return new Intl.ListFormat(locale).format(names);
}

function weekdayOf(date: string): number {
  return new Date(date).getUTCDay();
}

function dayNumber(date: string): number {
  return Number(date.slice(8));
}

/** `09:30` → "9:30". */
function clock(time: string): string {
  return `${String(Number(time.slice(0, 2)))}${time.slice(2)}`;
}
