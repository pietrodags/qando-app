import {
  dateInterpretationBodySchema,
  dateInterpretationSchema,
  type DateInterpretation,
} from '@qando/contracts/date-interpretations';
import { z } from 'zod';
import type { InterpretPhrase } from '../date-interpretations/interpret-phrase.js';
import { texts } from './texts.js';
import type { Tool } from './tool.js';

const { phrase, timeZone } = texts.tools.readDates.input;

const askedSchema = z.object({
  phrase: dateInterpretationBodySchema.shape.text.meta({ description: phrase }),
  timeZone: dateInterpretationBodySchema.shape.timeZone.meta({ description: timeZone }),
});

const readSchema = z.object(dateInterpretationSchema.shape);

type Read = DateInterpretation;

type Notice = Read['notices'][number];

type TimeLeftOut = Read['timesLeftOut'][number];

export function readDatesTool(interpret: InterpretPhrase): Tool<z.infer<typeof askedSchema>, Read> {
  return {
    name: 'read_date_phrase',
    title: texts.tools.readDates.title,
    description: texts.tools.readDates.description,
    effect: 'reads',
    input: askedSchema,
    data: readSchema,
    answer: async (_caller, { phrase, timeZone }) => {
      const read = await interpret({ text: phrase, timeZone, copyEdit: false });
      return { text: said(read), data: read };
    },
  };
}

/** Each time range left out once, with all its days, in the order the wizard tells them. */
function leftOut({ timesLeftOut, questionsNotAsked }: Read): TimeLeftOut[] {
  const told = new Map<string, TimeLeftOut & { dates: string[] }>();
  const readings = questionsNotAsked.flatMap(({ dates, morning, afternoon }) => [
    { time: morning, dates },
    { time: afternoon, dates },
  ]);
  for (const { time, dates } of [...timesLeftOut, ...readings]) {
    const key = `${time.start} ${time.end} ${String(time.nextDay ?? false)}`;
    const each = told.get(key) ?? { time, dates: [] };
    told.set(key, each);
    each.dates.push(...dates.filter((date) => !each.dates.includes(date)));
  }
  const lines = [...told.values()].map(({ time, dates }) => ({ time, dates: dates.sort() }));
  return lines.sort((one, other) => order(one).localeCompare(order(other)));
}

function order({ time, dates: [first] }: TimeLeftOut): string {
  return `${String(first)} ${time.start} ${time.nextDay ? 1 : 0} ${time.end}`;
}

function said(read: Read): string {
  const { options, questions, notices } = read;
  const timesLeftOut = leftOut(read);
  const { reading } = texts;
  const asked = (place: number) => {
    const question = questions[place];
    // Stryker disable next-line all: an option asks only a question the reading has; the check
    // is for the compiler.
    if (!question) throw new Error(`The reading has no question ${String(place)}`);
    return { number: place + 1, ...question };
  };
  const lines = [
    options.length === 0 ? reading.noOptions : reading.options(options.length),
    ...options.map(({ dates, time }) =>
      time?.kind === 'question'
        ? reading.optionAsked(dates, asked(time.question))
        : reading.option(dates, time),
    ),
  ];
  if (questions.length > 0) {
    lines.push(reading.questions, ...questions.map((_, number) => reading.question(asked(number))));
  }
  if (notices.length + timesLeftOut.length > 0) {
    lines.push(reading.notices, ...notices.map(noticeSaid), ...timesLeftOut.map(reading.leftOut));
  }
  if (questions.length + notices.length + timesLeftOut.length > 0) lines.push(reading.clarify);
  return lines.join('\n');
}

function noticeSaid(notice: Notice): string {
  const { notice: say } = texts.reading;
  switch (notice.kind) {
    case 'timeUnclear':
    case 'tooLate':
    case 'dayNotWritten':
      return notice.dates.length === 0
        ? say.unclear(notice.fragment)
        : say[notice.kind](notice.dates, notice.fragment);
    case 'unclear':
    case 'mismatch':
    case 'past':
      return say[notice.kind](notice.fragment);
    case 'pastTime':
      return say.pastTime(notice.fragment);
    case 'horizon':
    case 'tooMany':
      return say[notice.kind]();
  }
}
