import type { EmailType, EventVoterList } from '@qando/contracts/management';
import type { Option, VoterIdentity } from '@qando/contracts/public-events';
import type {
  Closing,
  ProposedOption,
  StoredEventState,
  ValidVote,
  VoteState,
} from '@qando/domain';
import { hashCapabilityToken } from '../../capability-token.js';
import type { SavedLists } from '../voter-lists/voter-lists.js';

/** Either one that manages the event grants it. */
export interface ManagementCredentials {
  readonly managementToken?: string | undefined;
  readonly accountId?: string | undefined;
}

export type ManagementMatch =
  | { readonly tokenHash: string; readonly ownerId?: string | undefined }
  | { readonly tokenHash?: string | undefined; readonly ownerId: string };

declare const resolved: unique symbol;

/**
 * Only `actingOrganizer` makes one, so every use case and port method that takes one has checked
 * the credentials first.
 */
export interface ActingOrganizer {
  /** The stored event's own ID, never shown: links carry the participation ID. */
  readonly eventId: string;
  readonly [resolved]: true;
}

export type ManagementAccess =
  { readonly status: 'granted'; readonly organizer: ActingOrganizer } | ManagementRefusal;

/**
 * `forbidden` is also the answer for an event that does not exist. `cancelled` is told whatever
 * the credential: the participation link already tells anyone.
 */
export type ManagementRefusal =
  | { readonly status: 'unauthenticated' }
  | { readonly status: 'forbidden' }
  | { readonly status: 'cancelled'; readonly title: string };

export type StoredEmail =
  | { readonly type: EmailType; readonly status: 'sent'; readonly sentAt: Date }
  | { readonly type: EmailType; readonly status: 'pending' | 'failed' };

export type StoredManagedEvent = {
  readonly title: string;
  readonly timeZone: string;
  readonly deadline: string;
  /** In chronological order. */
  readonly options: readonly Option[];
  readonly confirmedOption: Option | null;
  readonly participationId: string;
  readonly resultsId: string;
  readonly voterIdentity: VoterIdentity;
  /** Its people come unsorted. */
  readonly voterList: EventVoterList | null;
  /** Each participant's states by option ID, the organizer's own among them. */
  readonly votes: readonly Readonly<Record<string, VoteState>>[];
  readonly organizerVote: Readonly<Record<string, VoteState>> | null;
  /** The summary first. */
  readonly emails: readonly StoredEmail[];
} & StoredEventState;

export type StoredOwnEvent = {
  readonly participationId: string;
  readonly title: string;
  readonly deadline: string;
  readonly voters: number;
  readonly createdAt: Date;
} & StoredEventState;

export type LockedEvent = {
  readonly timeZone: string;
  /** In chronological order. */
  readonly optionIds: readonly string[];
  readonly confirmedOptionId: string | null;
  readonly voterIdentity: VoterIdentity;
  readonly voterList: EventVoterList | null;
  readonly organizerName: string;
  readonly organizerVoted: boolean;
  readonly othersVoted: boolean;
} & StoredEventState;

export interface VoterListToSet {
  /** The saved list the people came from. */
  readonly id: string;
  readonly name: string;
  /** With an ID, whoever has it on the event's list already; without one, somebody new. */
  readonly people: readonly { readonly id?: string | undefined; readonly name: string }[];
}

export interface EventChange {
  /**
   * The event, locked until the transaction ends: votes being stored finish first, and votes and
   * other changes sent meanwhile wait for this one. Undefined if it was deleted since the check.
   */
  lock(organizer: ActingOrganizer): Promise<LockedEvent | undefined>;
  /** Each participant's states by option ID. Read after `lock`: no vote is being stored then. */
  votes(organizer: ActingOrganizer): Promise<readonly Readonly<Record<string, VoteState>>[]>;
  /**
   * Stores the option as the event's final one, which closes voting; its "voting closed" email
   * is dropped unless it was sent, as it would ask to choose the date.
   */
  confirm(organizer: ActingOrganizer, optionId: string): Promise<void>;
  /**
   * Stores when voting closes, reopening it or closing it now, and queues the "voting closed"
   * email for that closing: it is sent once per closing, so one sent for an earlier closing is
   * due again.
   */
  setClosing(organizer: ActingOrganizer, closing: Closing): Promise<void>;
  /**
   * Replaces every option of the event with these, stored in their order with new IDs. Every vote
   * of the event is deleted with the old ones, so it is only asked while nobody but the organizer
   * has voted.
   */
  replaceOptions(organizer: ActingOrganizer, options: readonly ProposedOption[]): Promise<void>;
  /**
   * Stores the organizer's own vote, in place of the one they have. Without one, the vote cast
   * with the token of this hash becomes theirs, in a `named` event and under the vote's name alone:
   * any other may be of somebody else who used the browser.
   */
  vote(organizer: ActingOrganizer, vote: ValidVote, heldTokenHash?: string): Promise<void>;
  /**
   * Puts the list in the place of the event's, null letting anybody vote. Whoever stays keeps their
   * link and whether it was sent, under the name they come with; whoever is left out must not have
   * voted. Only a `named` event takes a list.
   */
  setVoterList(organizer: ActingOrganizer, list: VoterListToSet | null): Promise<void>;
  /** Nothing when nobody on the event's list has the ID. */
  markLinkSent(organizer: ActingOrganizer, voterId: string): Promise<void>;
  /**
   * In the same transaction. Reached after `lock` alone: an event is held before a list everywhere,
   * or two changes could wait for each other.
   */
  readonly savedLists: SavedLists;
}

/** Port to the stored events an organizer manages. */
export interface ManagedEvents {
  access(
    participationId: string,
    match: ManagementMatch,
  ): Promise<
    | { readonly status: 'managed'; readonly eventId: string }
    | { readonly status: 'cancelled'; readonly title: string }
    | { readonly status: 'not-managed' }
  >;
  /** Newest first; a cancelled event is no longer one of them. */
  ownedBy(accountId: string): Promise<readonly StoredOwnEvent[]>;
  /** Undefined if it was deleted since the access check. */
  event(organizer: ActingOrganizer): Promise<StoredManagedEvent | undefined>;
  /**
   * Makes the organizer's failed email of the type due again at `at`, for one more attempt;
   * answers whether it had failed (one sent, still being tried or never queued is left alone).
   */
  retryFailedEmail(organizer: ActingOrganizer, type: EmailType, at: Date): Promise<boolean>;
  /**
   * Cancels the event: deletes it and everything under it (options, votes, the confirmation, its
   * emails, sent or not) once the votes being stored finish, and keeps only its title behind its
   * participation and results links. Answers the title; undefined if it was deleted since the
   * check (another cancellation, its account's deletion or the scheduled deletion).
   */
  cancel(organizer: ActingOrganizer): Promise<string | undefined>;
  /** Runs the work in one transaction; it commits when the work's promise resolves. */
  change<T>(work: (change: EventChange) => Promise<T>): Promise<T>;
}

export async function actingOrganizer(
  managedEvents: ManagedEvents,
  participationId: string,
  { managementToken, accountId }: ManagementCredentials,
): Promise<ManagementAccess> {
  const tokenHash =
    managementToken === undefined ? undefined : hashCapabilityToken(managementToken);
  let match: ManagementMatch;
  if (tokenHash !== undefined) match = { tokenHash, ownerId: accountId };
  else if (accountId !== undefined) match = { ownerId: accountId };
  else return { status: 'unauthenticated' };
  const access = await managedEvents.access(participationId, match);
  switch (access.status) {
    case 'managed':
      return { status: 'granted', organizer: { eventId: access.eventId } as ActingOrganizer };
    case 'cancelled':
      return access;
    case 'not-managed':
      return { status: 'forbidden' };
  }
}

/**
 * For an event gone by the time it was locked or read, although the check had granted it: the
 * request is answered as any later one is, `cancelled` with the title when it was cancelled
 * meanwhile, `forbidden` when the scheduled deletion took it.
 */
export async function refusalSinceTheCheck(
  managedEvents: ManagedEvents,
  participationId: string,
  credentials: ManagementCredentials,
): Promise<ManagementRefusal> {
  const access = await actingOrganizer(managedEvents, participationId, credentials);
  return access.status === 'granted' ? { status: 'forbidden' } : access;
}
