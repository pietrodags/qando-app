import type { EmailState, ManagedEvent } from '@qando/contracts/management';
import { compareNames, decisionFacts, type EventState } from '@qando/domain';
import {
  actingOrganizer,
  refusalSinceTheCheck,
  type ActingOrganizer,
  type ManagedEvents,
  type ManagementCredentials,
  type ManagementRefusal,
  type StoredEmail,
  type StoredManagedEvent,
} from './managed-events.js';

export type ManagedEventReading =
  { readonly status: 'found'; readonly event: ManagedEvent } | ManagementRefusal;

export async function readManagedEvent(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  now: () => Date,
): Promise<ManagedEventReading> {
  const access = await actingOrganizer(managedEvents, participationId, credentials);
  if (access.status !== 'granted') return access;
  return readAsOrganizer(managedEvents, access.organizer, participationId, credentials, now);
}

/**
 * For whoever has just changed the event: their change is stored, and their credentials may no
 * longer be good, as their account may have given its events to another since (`moveAccountTo`).
 */
export async function readAsOrganizer(
  managedEvents: ManagedEvents,
  organizer: ActingOrganizer,
  participationId: string,
  credentials: ManagementCredentials,
  now: () => Date,
): Promise<ManagedEventReading> {
  const event = await managedEvents.event(organizer);
  if (!event) return refusalSinceTheCheck(managedEvents, participationId, credentials);
  return { status: 'found', event: managedEventOf(event, now()) };
}

function managedEventOf(event: StoredManagedEvent, at: Date): ManagedEvent {
  const { state: stored, closesAt, votes, emails, voterList, ...shown } = event;
  const optionIds = event.options.map(({ id }) => id);
  const facts = decisionFacts(optionIds, votes, { state: stored, closesAt }, at);
  return {
    ...shown,
    options: [...shown.options],
    ...(voterList && {
      voterList: {
        ...voterList,
        people: voterList.people.toSorted((a, b) => compareNames(a.name, b.name)),
      },
    }),
    ...facts,
    recommendedOptionIds: [...facts.recommendedOptionIds],
    emails: emails.map((email) => emailStateOf(email, facts.state)),
  };
}

/**
 * "Voting closed" is queued when the event is created, due just after voting closes: pending
 * while voting is open it waits for the closing (`scheduled`); once closed, it is being sent.
 */
function emailStateOf(email: StoredEmail, state: EventState): EmailState {
  if (email.status === 'sent') return { ...email, sentAt: email.sentAt.toISOString() };
  if (email.status === 'pending' && email.type === 'voting-closed' && state === 'open') {
    return { type: email.type, status: 'scheduled' };
  }
  return email;
}
