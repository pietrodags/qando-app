import { myEventSchema, type MyEvent } from '@qando/contracts/management';
import { z } from 'zod';
import { listMyEvents } from '../management/list-my-events.js';
import type { ManagedEvents } from '../management/managed-events.js';
import { texts } from './texts.js';
import type { Tool } from './tool.js';

const listedSchema = z.object({ events: z.array(z.object(myEventSchema.shape)) });

export function listEventsTool(
  managedEvents: ManagedEvents,
  now: () => Date,
): Tool<Record<string, never>, z.infer<typeof listedSchema>> {
  const line = ({ id, title, state, deadline, voters }: MyEvent) =>
    texts.answers.event({
      id,
      title,
      state: texts.state[state](deadline),
      voters: texts.voters(voters),
    });
  return {
    name: 'list_my_events',
    ...texts.tools.listEvents,
    effect: 'reads',
    input: z.object({}),
    data: listedSchema,
    answer: async ({ accountId }) => {
      const events = await listMyEvents(managedEvents, accountId, now);
      const text =
        events.length === 0
          ? texts.answers.noEvents
          : [texts.answers.events(events.length), ...events.map(line)].join('\n');
      return { text, data: { events } };
    },
  };
}
