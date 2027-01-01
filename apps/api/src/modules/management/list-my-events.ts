import type { MyEvent } from '@qando/contracts/management';
import { currentState } from '@qando/domain';
import type { ManagedEvents } from './managed-events.js';

export async function listMyEvents(
  managedEvents: ManagedEvents,
  accountId: string,
  now: () => Date,
): Promise<MyEvent[]> {
  const owned = await managedEvents.ownedBy(accountId);
  const at = now();
  return owned.map(({ participationId, title, deadline, state, closesAt, voters, createdAt }) => ({
    id: participationId,
    title,
    deadline,
    state: currentState({ state, closesAt }, at),
    voters,
    createdAt: createdAt.toISOString(),
  }));
}
