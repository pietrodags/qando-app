import type { DateInterpretation } from '@qando/contracts/date-interpretations';
import type { ProposedOption } from '@qando/domain';
import { type DateSelection, selectionOf } from './date-selection';

export type HalfOfDay = 'morning' | 'afternoon';

type Question = DateInterpretation['questions'][number];

export type TimeRead = Question['morning'];

type TimeLeftOut = DateInterpretation['timesLeftOut'][number];

export function markingOf(
  reading: DateInterpretation,
  answers: readonly HalfOfDay[],
  timed: boolean,
): DateSelection {
  const options = reading.options.map(({ dates, time }): ProposedOption => {
    if (dates.kind === 'range' || time === null) return { dates, time: null };
    if (time.kind !== 'question') return { dates, time };
    const question = reading.questions[time.question];
    const answer = answers[time.question];
    const picked = answer === question?.leftOut ? undefined : answer && question?.[answer];
    return { dates, time: picked ?? null };
  });
  // A day marked without the time said of it has a time still to choose: times are asked for, so
  // that the step that asks for it is there.
  const leftOut = timesLeftOut(reading, answers).length + reading.questionsNotAsked.length > 0;
  return selectionOf(options, timed || leftOut || reading.notices.some(asksTime));
}

export function timesLeftOut(
  reading: DateInterpretation,
  answers: readonly HalfOfDay[],
): readonly TimeLeftOut[] {
  const told = new Map<string, { time: TimeLeftOut['time']; dates: string[] }>();
  const tell = ({ time, dates }: TimeLeftOut) => {
    const key = `${time.start} ${time.end} ${String(time.nextDay ?? false)}`;
    const each = told.get(key) ?? { time, dates: [] };
    told.set(key, each);
    each.dates.push(...dates.filter((date) => !each.dates.includes(date)));
  };
  reading.timesLeftOut.forEach(tell);
  reading.questions.forEach(({ dates, leftOut, ...readings }, place) => {
    if (leftOut === undefined || answers[place] !== leftOut) return;
    const time = readings[leftOut];
    // Stryker disable next-line all: a reading no event can hold is a time range; the check is for
    // the compiler.
    if (time.kind === 'range') tell({ time, dates });
  });
  return [...told.values()];
}

function asksTime(notice: DateInterpretation['notices'][number]): boolean {
  return (notice.kind === 'timeUnclear' || notice.kind === 'tooLate') && notice.dates.length > 0;
}
