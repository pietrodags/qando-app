import {
  optionSchema,
  publicEventSchema,
  voterIdentitySchema,
  type PublicEvent,
} from '@qando/contracts/public-events';
import {
  resultsOptionSchema,
  resultsSchema,
  type Results,
  type ResultsOption,
} from '@qando/contracts/results';
import { z } from 'zod';
import type { ManagedEvents } from '../management/managed-events.js';
import { readOrganizerEvent, type EventResults } from '../results/read-results.js';
import { refusalOf } from './account-event.js';
import { answersOf, answersSaid, answersSchema, type Answers } from './organizer-vote.js';
import { texts } from './texts.js';
import { votingLinkOf, type Tool } from './tool.js';

const askedSchema = z.object({
  id: z.string().min(1).meta({ description: texts.tools.readEvent.input.id }),
});

/** A shape rebuilt from a contract's: with the contract's description, without its name. */
const describedAs = <Shape extends z.ZodType>(shape: Shape, contract: z.ZodType): Shape =>
  shape.meta({ description: contract.description });

const optionShape = describedAs(z.object(optionSchema.shape), optionSchema);
const { names } = resultsOptionSchema.shape;
const resultsOptionShape = describedAs(
  z.object({
    ...resultsOptionSchema.shape,
    option: optionShape,
    names: describedAs(z.object(names.unwrap().shape).optional(), names),
  }),
  resultsOptionSchema,
);
const readSchema = z.object({
  id: z.string(),
  votingLink: z.url(),
  event: describedAs(
    z.object({
      // `readOrganizerEvent` does not read it, and its absence would say that anybody votes.
      ...publicEventSchema.omit({ hasVoterList: true }).shape,
      voterIdentity: describedAs(z.enum(voterIdentitySchema.options), voterIdentitySchema),
      // An application may check the answer against the list of tools it read long ago, which
      // requires it.
      anonymous: z.boolean(),
      options: describedAs(z.array(optionShape), publicEventSchema.shape.options),
      confirmedOption: optionShape.nullable(),
    }),
    publicEventSchema,
  ),
  organizerVote: answersSchema.nullable(),
  results: describedAs(
    z.object({
      ...resultsSchema.shape,
      winners: describedAs(z.array(resultsOptionShape), resultsSchema.shape.winners),
      alternatives: describedAs(z.array(resultsOptionShape), resultsSchema.shape.alternatives),
      confirmedOption: optionShape.nullable(),
    }),
    resultsSchema,
  ),
});

export function readEventTool(
  managedEvents: ManagedEvents,
  eventResults: EventResults,
  now: () => Date,
  website: string,
): Tool<z.infer<typeof askedSchema>, z.infer<typeof readSchema>> {
  return {
    name: 'read_event',
    title: texts.tools.readEvent.title,
    description: texts.tools.readEvent.description,
    effect: 'reads',
    input: askedSchema,
    data: readSchema,
    answer: async ({ accountId }, { id }) => {
      const reading = await readOrganizerEvent(managedEvents, eventResults, id, accountId, now);
      if (reading.status !== 'found') return refusalOf(reading);
      const { event, results } = reading;
      const organizerVote =
        reading.organizerVote && answersOf(event.options, reading.organizerVote);
      const votingLink = votingLinkOf(website, id);
      return {
        text: eventSaid(event, organizerVote, results, votingLink),
        data: {
          id,
          votingLink,
          event: { ...event, anonymous: event.voterIdentity === 'anonymous' },
          organizerVote,
          results,
        },
      };
    },
  };
}

function eventSaid(
  event: PublicEvent,
  organizerVote: Answers | null,
  results: Results,
  votingLink: string,
): string {
  const say = texts.event;
  const { confirmedOption: confirmed } = event;
  const timed = event.options.some(({ time }) => time !== null);
  return [
    say.heading(
      event.title,
      texts.state[event.state](event.deadline),
      texts.voters(results.voters),
    ),
    say.votingLink(votingLink),
    ...(event.note === null ? [] : [say.note(event.note)]),
    ...say.voterIdentity[event.voterIdentity],
    say.options(timed ? event.timeZone : null),
    ...event.options.map(({ dates, time }) => say.option(dates, time)),
    ...(confirmed === null ? [] : [say.confirmed(confirmed.dates, confirmed.time)]),
    ...(organizerVote === null ? [] : [say.yourVote, ...answersSaid(organizerVote)]),
    ...(organizerVote === null && event.state === 'open' ? [say.notVoted] : []),
    ...resultsSaid(results),
    say.peoplesTexts,
  ].join('\n');
}

function resultsSaid(results: Results): string[] {
  const { outcome, winners, alternatives, confirmedOption } = results;
  if (outcome === 'no-votes') return [];
  const say = texts.event;
  const sentence =
    outcome === 'one'
      ? // Stryker disable next-line OptionalChaining: one date wins, so the first is always there.
        say.sentence.one(winners[0]?.option.dates.kind === 'range', confirmedOption !== null)
      : say.sentence[outcome];
  const dateSaid = ({ option, preferred, available, unavailable, names }: ResultsOption) =>
    say.result(option.dates, option.time, { preferred, available, unavailable }, names);
  return [
    say.tally(results),
    sentence,
    ...winners.map(dateSaid),
    ...(alternatives.length === 0
      ? []
      : [say.alternatives(alternatives.length), ...alternatives.map(dateSaid)]),
  ];
}
