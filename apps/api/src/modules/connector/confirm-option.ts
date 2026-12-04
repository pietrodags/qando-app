import { proposedOptionSchema, type ManagedEvent, type Option } from '@qando/contracts';
import { confirmationNotes, sameOption, type DecisionFacts } from '@qando/domain';
import { z } from 'zod';
import { confirmAsAsked } from '../management/confirm-option.js';
import type { ManagedEvents } from '../management/managed-events.js';
import { undecidedEvent } from './account-event.js';
import type { ConfirmationCodes } from './confirmation-code.js';
import { texts } from './texts.js';
import type { Caller, Refused, Said, Tool } from './tool.js';

const described = texts.tools.confirmOption.input;

const dateShape = z.object(proposedOptionSchema.shape);

const askedSchema = z.object({
  id: z.string().min(1).meta({ description: described.id }),
  option: dateShape.meta({ description: described.option }),
  code: z.string().optional().meta({ description: described.code }),
});

const confirmingSchema = z.object({
  id: z.string(),
  option: dateShape,
  confirmed: z.boolean(),
  code: z.string().nullable(),
});

type Asked = z.infer<typeof askedSchema>;
type Answered = Said<z.infer<typeof confirmingSchema>> | Refused;

export function confirmOptionTool(
  managedEvents: ManagedEvents,
  codes: ConfirmationCodes,
  now: () => Date,
): Tool<Asked, z.infer<typeof confirmingSchema>> {
  /** `retried`: the code held, but the event had changed once locked; nothing is tried twice. */
  async function answer(caller: Caller, asked: Asked, retried: boolean): Promise<Answered> {
    const { accountId } = caller;
    const event = await undecidedEvent(managedEvents, accountId, asked.id, now);
    if ('refused' in event) return event;
    const say = texts.confirm;
    const option = event.options.find((offered) => sameOption(offered, asked.option));
    if (!option) return { refused: say.notAnOption(event.title) };
    const { state, voters, recommendedOptionIds } = event;
    const facts: DecisionFacts = { state, voters, recommendedOptionIds };
    const confirming = {
      action: 'confirm',
      ...caller,
      eventId: asked.id,
      optionId: option.id,
      facts,
    } as const;
    const at = now();
    if (asked.code === undefined || retried || !codes.holds(asked.code, confirming, at)) {
      const code = codes.give(confirming, at);
      return {
        text: [
          retried || asked.code !== undefined ? say.codeVoid : say.nothingYet,
          say.question(event.title, option.dates, option.time),
          ...notesOf(event, option),
          say.final,
          say.code(code),
        ].join('\n'),
        data: { id: asked.id, option: asked.option, confirmed: false, code },
      };
    }
    const confirmation = await confirmAsAsked(
      managedEvents,
      asked.id,
      { accountId },
      option.id,
      facts,
      now,
    );
    // Anything else changed since the event was read: answered from the event as it is now.
    if (confirmation.status !== 'found') return answer(caller, asked, true);
    return {
      text: say.done(event.title, option.dates, option.time),
      data: { id: asked.id, option: asked.option, confirmed: true, code: null },
    };
  }

  return {
    name: 'confirm_option',
    title: texts.tools.confirmOption.title,
    description: texts.tools.confirmOption.description,
    effect: 'changes',
    input: askedSchema,
    data: confirmingSchema,
    answer: (caller, asked) => answer(caller, asked, false),
  };
}

function notesOf(event: ManagedEvent, option: Option): string[] {
  const say = texts.confirm;
  return confirmationNotes(event, option.id).map((note) => {
    switch (note) {
      case 'no-votes':
        return say.noVotes;
      case 'nobody-can-attend':
        return say.nobodyCanAttend;
      case 'not-recommended':
        return say.notRecommended(
          event.options.filter(({ id }) => event.recommendedOptionIds.includes(id)),
        );
      case 'open':
        return say.open;
      case 'open-no-votes':
        return say.openNoVotes;
    }
  });
}
