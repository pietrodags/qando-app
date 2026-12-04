import type { ManagedEvent } from '@qando/contracts';
import type { ManagedEvents, ManagementRefusal } from '../management/managed-events.js';
import { readManagedEvent } from '../management/read-managed-event.js';
import { texts } from './texts.js';
import type { Refused } from './tool.js';

export const refusalOf = (refusal: ManagementRefusal): Refused =>
  refusal.status === 'cancelled'
    ? { refused: texts.answers.cancelled(refusal.title) }
    : { refused: texts.answers.notFound };

export async function accountEvent(
  managedEvents: ManagedEvents,
  accountId: string,
  id: string,
  now: () => Date,
): Promise<ManagedEvent | Refused> {
  const reading = await readManagedEvent(managedEvents, id, { accountId }, now);
  return reading.status === 'found' ? reading.event : refusalOf(reading);
}

/** An event whose date is confirmed is refused with that date: a confirmation is final. */
export async function undecidedEvent(
  managedEvents: ManagedEvents,
  accountId: string,
  id: string,
  now: () => Date,
): Promise<ManagedEvent | Refused> {
  const event = await accountEvent(managedEvents, accountId, id, now);
  if ('refused' in event || event.confirmedOption === null) return event;
  const { dates, time } = event.confirmedOption;
  return { refused: texts.confirm.already(event.title, dates, time) };
}
