import { HttpErrorResponse } from '@angular/common/http';
import { type Signal, type WritableSignal, computed, inject, linkedSignal } from '@angular/core';
import { type MyVote, codeEmailSchema, sendVoterCodeEndpoint } from '@qando/contracts';
import { ApiClient } from '../../core/api/api-client';
import { type RequestFailure, requestFailure } from '../../core/api/request-failure';
import { Session } from '../../core/auth/session';
import { MyVotes } from './my-votes';

export type EmailShown =
  | { readonly kind: 'field'; readonly email: string }
  /** The email confirmed or, until then, that of the account signed in. */
  | { readonly kind: 'read'; readonly email: string; readonly confirmed: boolean }
  /** The vote this browser holds stands; its email is not known. */
  | { readonly kind: 'kept' };

export interface CodeSent {
  readonly kind: 'codeSent';
  /** As the API took it. */
  readonly email: string;
  readonly resendAfterSeconds: number;
}

/** `found`: the email has a vote the voter has not seen, and going on would replace it. */
export type Confirmed = 'ready' | 'found';

export interface EmailFailure {
  readonly of: 'code' | 'confirmation';
  readonly failure: RequestFailure;
}

type Given =
  | { readonly kind: 'nothing' }
  | { readonly kind: 'asked'; readonly email: string }
  | { readonly kind: 'confirmed'; readonly email: string; readonly vote: MyVote | null };

interface Failed {
  readonly of: EmailFailure['of'];
  readonly error: unknown;
}

/**
 * The email of a voter, in an event that asks for it, and the vote it has there. It starts anew
 * with each event. Must be created in an injection context.
 */
export class VoterEmail {
  readonly shown: Signal<EmailShown>;
  /** The vote going on would replace: the email's or, until one is given, this browser's. */
  readonly vote: Signal<MyVote | null>;
  /** Why `give` could not go on; null once another email is typed. */
  readonly failure: Signal<EmailFailure | null>;

  private readonly api = inject(ApiClient);
  private readonly myVotes = inject(MyVotes);
  private readonly session = inject(Session);
  private readonly eventId: Signal<string>;
  private readonly given: WritableSignal<Given>;
  private readonly failed: WritableSignal<Failed | null>;

  /** `asked`: the email in the field from the start; null to start with the one known, if any. */
  constructor(
    eventId: Signal<string>,
    browserVote: Signal<MyVote | null>,
    asked: Signal<string | null>,
  ) {
    this.eventId = eventId;
    this.given = linkedSignal<string, Given>({
      source: eventId,
      computation: () => {
        const email = asked();
        return email === null ? { kind: 'nothing' } : { kind: 'asked', email };
      },
    });
    this.failed = linkedSignal<Given, Failed | null>({
      source: this.given,
      computation: () => null,
    });
    this.vote = computed(() => {
      const given = this.given();
      if (given.kind === 'nothing') return browserVote();
      return given.kind === 'confirmed' ? given.vote : null;
    });
    this.shown = computed<EmailShown>(() => {
      const given = this.given();
      if (given.kind === 'asked') return { kind: 'field', email: given.email };
      if (given.kind === 'confirmed') return { kind: 'read', email: given.email, confirmed: true };
      if (browserVote() !== null) return { kind: 'kept' };
      const account = this.session.account();
      return account
        ? { kind: 'read', email: account.email, confirmed: false }
        : { kind: 'field', email: '' };
    });
    const failure = requestFailure(() => this.failed()?.error);
    this.failure = computed(() => {
      const [failed, told] = [this.failed(), failure()];
      return failed && told && { of: failed.of, failure: told };
    });
  }

  type(email: string): void {
    this.given.set({ kind: 'asked', email });
  }

  /** Asks for an email in the field, whatever was shown: another one, or `email` to correct it. */
  ask(email = ''): void {
    this.given.set({ kind: 'asked', email });
  }

  /**
   * Confirms the email shown, which must be an address. Without a session of its account it sends a
   * code to it, for `confirm`. Null once the page has gone to another event. Rejects with the API's
   * error, which `failure` then tells.
   */
  async give(): Promise<{ readonly kind: Confirmed } | CodeSent | null> {
    const eventId = this.eventId();
    const shown = this.shown();
    if (shown.kind === 'kept' || (shown.kind === 'read' && shown.confirmed)) {
      return { kind: 'ready' };
    }
    const email = codeEmailSchema.parse(shown.email);
    this.failed.set(null);
    // Nobody else tries without a code: each refusal counts in a limit the whole network shares.
    if (email === this.session.account()?.email) {
      const kind = await this.telling('confirmation', this.confirmBySession(email));
      if (eventId !== this.eventId()) return null;
      if (kind !== null) return { kind };
    }
    const resendAfterSeconds = await this.telling('code', this.sendCode(email));
    return eventId === this.eventId() ? { kind: 'codeSent', email, resendAfterSeconds } : null;
  }

  /** Sends a code, replacing the last one: answers the seconds until another may be asked. */
  async sendCode(email: string): Promise<number> {
    const { resendAfterSeconds } = await this.api.send(sendVoterCodeEndpoint, {
      params: { id: this.eventId() },
      body: { email },
    });
    return resendAfterSeconds;
  }

  /** Without a code, the session of the email's account confirms it. */
  async confirm(email: string, code?: string): Promise<Confirmed> {
    const eventId = this.eventId();
    const vote = await this.myVotes.confirmEmail(eventId, email, code);
    if (eventId === this.eventId()) this.given.set({ kind: 'confirmed', email, vote });
    return vote === null ? 'ready' : 'found';
  }

  /**
   * Reads the vote sent from another device since the email was confirmed. False when it cannot be
   * read: the email is then asked again, as a vote sent now would replace one the voter has not
   * seen.
   */
  async findVote(): Promise<boolean> {
    const eventId = this.eventId();
    const given = this.given();
    const stored = await this.myVotes.stored(eventId);
    const vote = stored.kind === 'voted' ? stored.vote : null;
    if (eventId === this.eventId() && given.kind === 'confirmed') {
      if (vote) this.given.set({ ...given, vote });
      else this.ask(given.email);
    }
    return vote !== null;
  }

  /** Null when the session has ended. */
  private async confirmBySession(email: string): Promise<Confirmed | null> {
    try {
      return await this.confirm(email);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) return null;
      throw error;
    }
  }

  private async telling<T>(of: EmailFailure['of'], request: Promise<T>): Promise<T> {
    const eventId = this.eventId();
    try {
      return await request;
    } catch (error) {
      if (eventId === this.eventId()) this.failed.set({ of, error });
      throw error;
    }
  }
}
