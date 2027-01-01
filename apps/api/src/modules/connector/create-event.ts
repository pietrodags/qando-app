import { createEventBodySchema, proposedOptionSchema } from '@qando/contracts/management';
import { voterIdentitySchema } from '@qando/contracts/public-events';
import {
  onQuarter,
  type NewEventProblem,
  type OrganizerNameProblem,
  type ProposedOption,
} from '@qando/domain';
import { z } from 'zod';
import { createEventOnce, type NewEvents } from '../events/create-event.js';
import { texts } from './texts.js';
import { votingLinkOf, type Tool } from './tool.js';

type Problem = OrganizerNameProblem | NewEventProblem;

const described = texts.tools.createEvent.input;
const body = createEventBodySchema.shape;

const askedSchema = z.object({
  title: body.title.meta({ description: described.title }),
  organizerName: body.organizerName.meta({ description: described.organizerName }),
  note: body.note.meta({ description: described.note }),
  options: z.array(z.object(proposedOptionSchema.shape)).meta({ description: described.options }),
  deadline: body.deadline.meta({ description: described.deadline }),
  timeZone: body.timeZone.meta({ description: described.timeZone }),
  voterIdentity: z
    .enum(voterIdentitySchema.options)
    .optional()
    .meta({ description: described.voterIdentity }),
  // An application may keep the list of tools it read long ago, and ask for an anonymous vote
  // with it: left out, that event would ask for names.
  anonymous: z.boolean().optional().meta({ description: described.anonymous }),
});

const createdSchema = z.object({ id: z.string(), title: z.string(), votingLink: z.url() });

export function createEventTool(
  newEvents: NewEvents,
  now: () => Date,
  website: string,
): Tool<z.infer<typeof askedSchema>, z.infer<typeof createdSchema>> {
  return {
    name: 'create_event',
    title: texts.tools.createEvent.title,
    description: texts.tools.createEvent.description,
    effect: 'adds',
    input: askedSchema,
    data: createdSchema,
    answer: async ({ accountId }, { anonymous, voterIdentity, ...event }) => {
      const creation = await createEventOnce(
        newEvents,
        accountId,
        { ...event, voterIdentity: voterIdentity ?? (anonymous ? 'anonymous' : 'named') },
        now(),
      );
      switch (creation.status) {
        case 'created': {
          const { title, organizerName, links } = creation;
          const sent = event.organizerName?.trim();
          const votingLink = votingLinkOf(website, links.participationId);
          return {
            text: [
              texts.answers.created(title, votingLink),
              ...(sent && sent !== organizerName
                ? [texts.answers.accountName(organizerName, sent)]
                : []),
            ].join(' '),
            data: { id: links.participationId, title, votingLink },
          };
        }
        case 'rejected': {
          const said = toSay(creation.problems, event.options).map((problem) =>
            problemSaid(problem, event.options),
          );
          return { refused: texts.answers.notCreated([...new Set(said)]) };
        }
        case 'limited':
          return { refused: texts.limits.events(creation.retryAfterSeconds) };
      }
    },
  };
}

/**
 * A time range within a single clock hour is left out of an option that starts off the quarters,
 * as its way to the next hour, from that start ("20:10–21:00"), would be off them too; once the
 * start is on a quarter, the next call says it.
 */
function toSay(problems: readonly Problem[], options: readonly ProposedOption[]): Problem[] {
  return problems.filter(
    (problem) =>
      problem.code !== 'TIME_RANGE_WITHIN_ONE_HOUR' ||
      onQuarter(endsOf(optionAt(options, problem.index).time)[0]),
  );
}

function problemSaid(problem: Problem, options: readonly ProposedOption[]): string {
  const say = texts.problems;
  switch (problem.code) {
    case 'NAME_MISSING':
      return say.nameMissing;
    case 'NAME_TOO_SHORT':
      return say.nameTooShort;
    case 'NAME_TOO_LONG':
      return say.nameTooLong;
    case 'TITLE_MISSING':
      return say.titleMissing;
    case 'TITLE_TOO_LONG':
      return say.titleTooLong;
    case 'NO_OPTIONS':
      return say.optionsMissing;
    case 'TOO_MANY_OPTIONS':
      return say.tooMany;
    case 'DEADLINE_PAST':
      return say.deadlinePast;
    case 'DEADLINE_TOO_FAR':
      return say.deadlineTooFar;
    case 'NOTE_TOO_LONG':
      return say.noteTooLong;
    case 'DATE_TOO_FAR':
      return say.horizon;
  }
  const { dates, time } = optionAt(options, problem.index);
  const day = dates.kind === 'single' ? dates.date : dates.start;
  switch (problem.code) {
    case 'DATE_PAST':
      return say.past(day);
    case 'DATE_RANGE_DEGENERATE':
      return dates.kind === 'range' && dates.end < dates.start
        ? say.dateRangeBackwards(dates)
        : say.dateRangeDegenerate(dates);
    case 'TIME_ON_DATE_RANGE':
      return say.timeOnDateRange(dates);
    case 'WHOLE_DAY_WITH_TIMES':
      return say.wholeDayWithTimes(day);
    case 'DUPLICATE':
      return say.duplicate(dates, time);
  }
  const [start, end] = endsOf(time);
  switch (problem.code) {
    case 'TIME_OFF_QUARTER':
      return say.offQuarter(onQuarter(start) ? end : start, day);
    case 'TIME_RANGE_DEGENERATE':
      return say.rangeDegenerate(start, end, day);
    case 'TIME_RANGE_WITHIN_ONE_HOUR':
      return say.rangeWithinHour(start, end);
  }
}

function optionAt(options: readonly ProposedOption[], index: number): ProposedOption {
  const option = options[index];
  // Stryker disable next-line all: the domain names only an option the call has; the check is for
  // the compiler.
  if (!option) throw new Error(`The call has no option ${String(index)}`);
  return option;
}

function endsOf(time: ProposedOption['time']): [string, string] {
  // Stryker disable next-line all: the domain finds a fault of a time only in an option that has
  // one; the check is for the compiler.
  if (!time) throw new Error('The option has no time');
  return time.kind === 'single' ? [time.at, time.at] : [time.start, time.end];
}
