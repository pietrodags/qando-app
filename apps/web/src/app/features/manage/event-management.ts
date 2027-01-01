import { HttpErrorResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import {
  cancelEventEndpoint,
  changeDeadlineEndpoint,
  closeVotingEndpoint,
  confirmOptionEndpoint,
  managedEventEndpoint,
  organizerVoteEndpoint,
  replaceOptionsEndpoint,
  retryEmailEndpoint,
  type EmailState,
  type EmailType,
  type ManagedEvent,
  type OrganizerVoteBody,
} from '@qando/contracts/management';
import type { ProposedOption } from '@qando/domain';
import { ApiClient } from '../../core/api/api-client';
import { apiError } from '../../core/api/api-resource';
import { ManagementTokens } from '../../core/auth/management-tokens';

/**
 * What the management page shows of an event. `signIn`: the request carried no credential, neither
 * a management link's token nor a live session; `refused`: its credential does not manage the
 * event.
 */
export type Management =
  | { readonly kind: 'managed'; readonly event: ManagedEvent }
  | { readonly kind: 'signIn' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'cancelled'; readonly title: string };

/**
 * `optionsChanged`: nothing was confirmed, as the options were replaced (from another tab or
 * device) since the page read them; `event` holds the new ones.
 */
export type ConfirmAnswer =
  Management | { readonly kind: 'optionsChanged'; readonly event: ManagedEvent };

/**
 * `refused`: the event no longer takes new options (confirmed, closed, cancelled) or this browser
 * no longer manages it; its management page shows which. `ownVoteMeanwhile`: only the organizer has
 * voted, and the save did not say that their vote goes with the options.
 */
export type OptionsSave =
  'saved' | 'votedMeanwhile' | 'ownVoteMeanwhile' | 'optionsOutdated' | 'refused';

/**
 * An event: nothing was stored, as its options were replaced; it holds the new ones. `refused` as
 * in `OptionsSave`, of a vote.
 */
export type VoteAnswer = 'voted' | 'refused' | ManagedEvent;

export type OptionsLock = 'voted' | 'closed';

/**
 * Null while the options can change. Votes come first: they hold the options whatever the state,
 * save the organizer's own, which goes with them. The API refuses new options for the same reasons.
 */
export function optionsLock({ state, voters, organizerVote }: ManagedEvent): OptionsLock | null {
  if (voters > (organizerVote === null ? 0 : 1)) return 'voted';
  return state === 'open' ? null : 'closed';
}

export type RetryAnswer = { readonly kind: 'retried'; readonly email: EmailState } | Management;

interface ManagementHeaders {
  readonly headers?: { readonly 'x-management-token': string };
}

/**
 * An `eventId` is the participation ID of the event's link. A request the API turns down because
 * the event changed meanwhile (another tab, another device) is not a failure: its method answers
 * the event as it now is (`replaceOptions` and `vote`, what `OptionsSave` and `VoteAnswer` say).
 */
@Service()
export class EventManagement {
  private readonly api = inject(ApiClient);
  private readonly tokens = inject(ManagementTokens);

  read(eventId: string): Promise<Management> {
    return this.readWith(eventId, this.headers(eventId));
  }

  /**
   * The event as the account signed in manages it, or null when it does not: whoever holds its
   * management token alone may be a helper.
   */
  async ofSession(eventId: string): Promise<ManagedEvent | null> {
    const read = await this.readWith(eventId, {});
    return read.kind === 'managed' ? read.event : null;
  }

  private async readWith(eventId: string, headers: ManagementHeaders): Promise<Management> {
    try {
      return await this.answer(
        this.api.send(managedEventEndpoint, { params: { id: eventId }, ...headers }),
      );
    } catch (error) {
      // A malformed event ID: no link of an event the browser could manage.
      if (error instanceof HttpErrorResponse && error.status === 400) return { kind: 'refused' };
      throw error;
    }
  }

  /**
   * The organizer's own vote; sent again, it replaces the one before. `heldToken` is of a vote they
   * had cast as anybody else, which becomes this one.
   */
  async vote(
    eventId: string,
    votes: OrganizerVoteBody['votes'],
    heldToken?: string,
  ): Promise<VoteAnswer> {
    const held = heldToken === undefined ? {} : { 'x-vote-token': heldToken };
    try {
      await this.api.send(organizerVoteEndpoint, {
        params: { id: eventId },
        headers: { ...this.headers(eventId).headers, ...held },
        body: { votes },
      });
      return 'voted';
    } catch (error) {
      const refused = apiError(organizerVoteEndpoint, error);
      if (refused?.status === 409 && refused.body.error.code === 'OPTIONS_CHANGED') {
        const now = await this.read(eventId);
        return now.kind === 'managed' ? now.event : 'refused';
      }
      if (noLongerTaken(error)) return 'refused';
      throw error;
    }
  }

  async confirm(eventId: string, optionId: string): Promise<ConfirmAnswer> {
    try {
      return await this.answer(
        this.api.send(confirmOptionEndpoint, {
          params: { id: eventId },
          ...this.headers(eventId),
          body: { optionId },
        }),
      );
    } catch (error) {
      const refused = apiError(confirmOptionEndpoint, error);
      if (refused?.status === 409 && refused.body.error.code === 'OPTIONS_CHANGED') {
        const now = await this.read(eventId);
        return now.kind === 'managed' ? { kind: 'optionsChanged', event: now.event } : now;
      }
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      if (status === 409 || status === 400) return this.read(eventId);
      throw error;
    }
  }

  async retry(eventId: string, type: EmailType): Promise<RetryAnswer> {
    try {
      const email = await this.api.send(retryEmailEndpoint, {
        params: { id: eventId, type },
        ...this.headers(eventId),
      });
      return { kind: 'retried', email };
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      if (status === 409 || status === 400) return this.read(eventId);
      return this.refusal(error);
    }
  }

  /**
   * `deadline` is `YYYY-MM-DD`; moving it reopens voting if it had closed. A day the API no longer
   * allows (it became yesterday at midnight) rejects, as a failure.
   */
  async changeDeadline(eventId: string, deadline: string): Promise<Management> {
    try {
      return await this.answer(
        this.api.send(changeDeadlineEndpoint, {
          params: { id: eventId },
          ...this.headers(eventId),
          body: { deadline },
        }),
      );
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) return this.read(eventId);
      throw error;
    }
  }

  /** On an event already closed nothing changes. */
  async closeVoting(eventId: string): Promise<Management> {
    try {
      return await this.answer(
        this.api.send(closeVotingEndpoint, { params: { id: eventId }, ...this.headers(eventId) }),
      );
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      if (status === 409 || status === 400) return this.read(eventId);
      throw error;
    }
  }

  /**
   * `replacing` holds the IDs of the options the editor started from: unless those are still the
   * event's, nothing changes. `deletesVote`: the organizer knows that their own vote goes with
   * them. Options the API turns down reject too, as a request that did not get through.
   */
  async replaceOptions(
    eventId: string,
    options: readonly ProposedOption[],
    replacing: readonly string[],
    deletesVote = false,
  ): Promise<OptionsSave> {
    try {
      await this.api.send(replaceOptionsEndpoint, {
        params: { id: eventId },
        ...this.headers(eventId),
        body: {
          options: [...options],
          replacesOptionIds: [...replacing],
          ...(deletesVote && { deletesVote }),
        },
      });
      return 'saved';
    } catch (error) {
      const refused = apiError(replaceOptionsEndpoint, error);
      const code = refused?.status === 409 ? refused.body.error.code : null;
      if (code === 'OPTIONS_CHANGED') return 'optionsOutdated';
      if (code === 'VOTES_EXIST') {
        const now = await this.read(eventId);
        if (now.kind !== 'managed') return 'refused';
        return optionsLock(now.event) === 'voted' ? 'votedMeanwhile' : 'ownVoteMeanwhile';
      }
      if (noLongerTaken(error)) return 'refused';
      throw error;
    }
  }

  async cancel(eventId: string): Promise<Management> {
    try {
      const { title } = await this.api.send(cancelEventEndpoint, {
        params: { id: eventId },
        ...this.headers(eventId),
      });
      return { kind: 'cancelled', title };
    } catch (error) {
      return this.refusal(error);
    }
  }

  private async answer(sent: Promise<ManagedEvent>): Promise<Management> {
    try {
      return { kind: 'managed', event: await sent };
    } catch (error) {
      return this.refusal(error);
    }
  }

  private refusal(error: unknown): Management {
    const refusal = apiError(managedEventEndpoint, error);
    if (refusal?.status === 410) return { kind: 'cancelled', title: refusal.body.error.title };
    const status = error instanceof HttpErrorResponse ? error.status : undefined;
    if (status === 401) return { kind: 'signIn' };
    if (status === 403) return { kind: 'refused' };
    throw error;
  }

  private headers(eventId: string): ManagementHeaders {
    const token = this.tokens.of(eventId);
    return token === null ? {} : { headers: { 'x-management-token': token } };
  }
}

function noLongerTaken(error: unknown): boolean {
  return error instanceof HttpErrorResponse && [401, 403, 409, 410].includes(error.status);
}
