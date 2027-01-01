import { inject } from '@angular/core';
import type { ManagedEvent } from '@qando/contracts/management';
import { EventManagement } from '../manage/event-management';
import { MyVotes } from '../vote/my-votes';

/**
 * Makes what asks for an event that the account signed in owns, or null: the organizer's vote held
 * by this browser is then left to their session. Must be called in an injection context.
 */
export function ownedBySession(): (eventId: string) => Promise<ManagedEvent | null> {
  const [management, myVotes] = [inject(EventManagement), inject(MyVotes)];
  return async (eventId) => {
    const event = await management.ofSession(eventId);
    if (event) myVotes.leaveToSession(eventId);
    return event;
  };
}
