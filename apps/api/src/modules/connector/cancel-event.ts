import { z } from 'zod';
import { cancelEvent } from '../management/cancel-event.js';
import type { ManagedEvents } from '../management/managed-events.js';
import { accountEvent, refusalOf } from './account-event.js';
import type { ConfirmationCodes } from './confirmation-code.js';
import { texts } from './texts.js';
import type { Caller, Refused, Said, Tool } from './tool.js';

const described = texts.tools.cancelEvent.input;

const askedSchema = z.object({
  id: z.string().min(1).meta({ description: described.id }),
  code: z.string().optional().meta({ description: described.code }),
});

const cancellingSchema = z.object({
  id: z.string(),
  cancelled: z.boolean(),
  code: z.string().nullable(),
});

type Asked = z.infer<typeof askedSchema>;
type Cancelled = z.infer<typeof cancellingSchema>;

export function cancelEventTool(
  managedEvents: ManagedEvents,
  codes: ConfirmationCodes,
  now: () => Date,
): Tool<Asked, Cancelled> {
  async function answer(caller: Caller, { id, code }: Asked): Promise<Said<Cancelled> | Refused> {
    const { accountId } = caller;
    const event = await accountEvent(managedEvents, accountId, id, now);
    if ('refused' in event) return event;
    const say = texts.cancel;
    const cancelling = { action: 'cancel', ...caller, eventId: id } as const;
    const at = now();
    if (code === undefined || !codes.holds(code, cancelling, at)) {
      const given = codes.give(cancelling, at);
      return {
        text: [
          code === undefined ? say.nothingYet : say.codeVoid,
          say.question(event.title),
          say.deletes,
          say.links,
          say.final,
          say.code(given),
        ].join('\n'),
        data: { id, cancelled: false, code: given },
      };
    }
    const cancellation = await cancelEvent(managedEvents, id, { accountId });
    if (cancellation.status !== 'deleted') return refusalOf(cancellation);
    return { text: say.done(cancellation.title), data: { id, cancelled: true, code: null } };
  }

  return {
    name: 'cancel_event',
    title: texts.tools.cancelEvent.title,
    description: texts.tools.cancelEvent.description,
    effect: 'changes',
    input: askedSchema,
    data: cancellingSchema,
    answer,
  };
}
