import { HttpErrorResponse } from '@angular/common/http';
import { Service, inject, signal } from '@angular/core';
import {
  cancelEventEndpoint,
  changeDeadlineEndpoint,
  closeVotingEndpoint,
  confirmOptionEndpoint,
  managedEventEndpoint,
  managementTokenSchema,
  replaceOptionsEndpoint,
  retryEmailEndpoint,
  type EmailState,
  type EmailType,
  type ManagedEvent,
} from '@qando/contracts';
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
 * no longer manages it; its management page shows which.
 */
export type OptionsSave = 'saved' | 'votedMeanwhile' | 'optionsOutdated' | 'refused';

export type OptionsLock = 'voted' | 'closed';

/**
 * Null while the options can change. Votes come first: they hold the options whatever the state.
 * The API refuses new options for the same reasons.
 */
export function optionsLock({ state, voters }: ManagedEvent): OptionsLock | null {
  if (voters > 0) return 'voted';
  return state === 'open' ? null : 'closed';
}

export type RetryAnswer = { readonly kind: 'retried'; readonly email: EmailState } | Management;

/**
 * An `eventId` is the participation ID of the event's link. A management link's token is sent in
 * `X-Management-Token`, never in an address. A request the API turns down because the event changed
 * meanwhile (another tab, another device) answers the event as it now is; only one that did not get
 * through (network, server, rate limit) rejects, for the page to offer trying again.
 */
@Service()
export class EventManagement {
  private readonly api = inject(ApiClient);
  private readonly tokens = inject(ManagementTokens);
  private readonly claimCount = signal(0);
  /**
   * How many management links this page has taken: a page that shows an event reads it again
   * when it grows, as when the full link is pasted over the refused page of its event.
   */
  readonly claims = this.claimCount.asReadonly();

  /** A malformed token (a link cut short) is ignored. */
  claim(eventId: string, token: string): void {
    if (!managementTokenSchema.safeParse(token).success) return;
    this.tokens.keep(eventId, token);
    this.claimCount.update((count) => count + 1);
  }

  async read(eventId: string): Promise<Management> {
    try {
      return await this.answer(
        this.api.send(managedEventEndpoint, { params: { id: eventId }, ...this.headers(eventId) }),
      );
    } catch (error) {
      // A malformed event ID: no link of an event the browser could manage.
      if (error instanceof HttpErrorResponse && error.status === 400) return { kind: 'refused' };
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
   * event's, nothing changes. Options the API turns down reject too, as a request that did not get
   * through.
   */
  async replaceOptions(
    eventId: string,
    options: readonly ProposedOption[],
    replacing: readonly string[],
  ): Promise<OptionsSave> {
    try {
      await this.api.send(replaceOptionsEndpoint, {
        params: { id: eventId },
        ...this.headers(eventId),
        body: { options: [...options], replacesOptionIds: [...replacing] },
      });
      return 'saved';
    } catch (error) {
      const refused = apiError(replaceOptionsEndpoint, error);
      if (refused?.status === 409) {
        const { code } = refused.body.error;
        if (code === 'VOTES_EXIST') return 'votedMeanwhile';
        if (code === 'OPTIONS_CHANGED') return 'optionsOutdated';
        return 'refused';
      }
      const status = error instanceof HttpErrorResponse ? error.status : undefined;
      if (status === 401 || status === 403 || status === 410) return 'refused';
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

  private headers(eventId: string): { headers?: { 'x-management-token': string } } {
    const token = this.tokens.of(eventId);
    return token === null ? {} : { headers: { 'x-management-token': token } };
  }
}
