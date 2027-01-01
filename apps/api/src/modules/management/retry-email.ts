import type { EmailState, EmailType } from '@qando/contracts/management';
import {
  actingOrganizer,
  type ManagedEvents,
  type ManagementCredentials,
  type ManagementRefusal,
} from './managed-events.js';

export type EmailRetry =
  | { readonly status: 'retried'; readonly email: EmailState }
  | ManagementRefusal
  | { readonly status: 'not-failed' };

export async function retryEmail(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
  type: EmailType,
  now: () => Date,
): Promise<EmailRetry> {
  const access = await actingOrganizer(managedEvents, participationId, credentials);
  if (access.status !== 'granted') return access;
  if (await managedEvents.retryFailedEmail(access.organizer, type, now())) {
    return { status: 'retried', email: { type, status: 'pending' } };
  }
  // No failed email may also mean the event was cancelled since the check (its emails went with
  // it): the request is resolved again and answered as any later one.
  const again = await actingOrganizer(managedEvents, participationId, credentials);
  return again.status === 'granted' ? { status: 'not-failed' } : again;
}
