import type { DateInterpretation } from '@qando/contracts';
import type { DatesRead } from '@qando/date-reader';
import { withinOneHour } from '@qando/domain';

type Question = DatesRead['questions'][number];
type TimeRead = Question['morning'];
type RangeRead = Extract<TimeRead, { kind: 'range' }>;
type Option = DateInterpretation['options'][number];
type HeldTime = DateInterpretation['questions'][number]['morning'];
type QuestionNotAsked = DateInterpretation['questionsNotAsked'][number];

/**
 * What an event can hold of a reading, decided here for every client that reads a phrase: the
 * wizard marks it and the assistant is told it.
 */
export function heldReading(reading: DatesRead): DateInterpretation {
  const timesLeftOut = new Map<string, { time: RangeRead; dates: string[] }>();
  const leaveOut = (time: RangeRead, date: string) => {
    const key = `${time.start} ${time.end} ${String(time.nextDay ?? false)}`;
    const told = timesLeftOut.get(key) ?? { time, dates: [] };
    timesLeftOut.set(key, told);
    if (!told.dates.includes(date)) told.dates.push(date);
  };

  const places = new Map<Question, number>();
  const questions: DateInterpretation['questions'] = [];
  const questionsNotAsked: QuestionNotAsked[] = [];
  for (const question of reading.questions) {
    const { morning, afternoon } = question;
    if (unheld(morning) && unheld(afternoon)) {
      questionsNotAsked.push({ ...question, morning, afternoon });
      continue;
    }
    places.set(question, questions.length);
    // Asked while an event can hold one reading at least: the other is said (`leftOut`), as the
    // organizer may still mean it. The reader ends both readings of a question on the same day,
    // so one asked has none that ends on the next.
    questions.push({
      ...question,
      morning: held(morning),
      afternoon: held(afternoon),
      ...(unheld(morning) && { leftOut: 'morning' }),
      ...(unheld(afternoon) && { leftOut: 'afternoon' }),
    });
  }

  const options = reading.options.map(({ dates, time }): Option => {
    // A range of days has no time in a reading.
    if (dates.kind === 'range' || time === null) return { dates, time: null };
    if (time.kind !== 'question') {
      if (!unheld(time)) return { dates, time: held(time) };
      leaveOut(time, dates.date);
      return { dates, time: null };
    }
    const question = reading.questions[time.question];
    // Stryker disable next-line all: an option asks only a question the reading has; the check is
    // for the compiler.
    if (!question) throw new Error(`The reading has no question ${String(time.question)}`);
    const place = places.get(question);
    // Not asked: the question is told among those not asked.
    return { dates, time: place === undefined ? null : { kind: 'question', question: place } };
  });

  // A day is either a whole day or its times, and a whole day once.
  const timed = new Set(
    options.flatMap(({ dates, time }) => (dates.kind === 'single' && time ? [dates.date] : [])),
  );
  const wholeDays = new Set<string>();
  const kept = options.filter(({ dates, time }) => {
    if (dates.kind === 'range' || time) return true;
    if (timed.has(dates.date) || wholeDays.has(dates.date)) return false;
    wholeDays.add(dates.date);
    return true;
  });

  return {
    options: kept,
    questions,
    notices: reading.notices,
    timesLeftOut: [...timesLeftOut.values()],
    questionsNotAsked,
  };
}

/** Within one hour: the hours of a day are not drawn small enough to show such a range. */
function unheld(time: TimeRead): time is RangeRead {
  return time.kind === 'range' && (time.nextDay === true || withinOneHour(time));
}

function held(time: TimeRead): HeldTime {
  return time.kind === 'single' ? time : { kind: 'range', start: time.start, end: time.end };
}
