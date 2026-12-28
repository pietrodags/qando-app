import { HttpErrorResponse } from '@angular/common/http';
import {
  type Signal,
  type WritableSignal,
  computed,
  inject,
  linkedSignal,
  resource,
} from '@angular/core';
import {
  type CastVoteBody,
  type MyVote,
  codeEmailSchema,
  sendVoterCodeEndpoint,
} from '@qando/contracts';
import { ApiClient } from '../../core/api/api-client';
import { type RequestFailure, requestFailure } from '../../core/api/request-failure';
import { Session } from '../../core/auth/session';
import { markedSignedIn } from '../../core/auth/signed-in-mark';
import { type CastVote, MyVotes, type StoredVote } from './my-votes';

export type EmailShown =
  | { readonly kind: 'field'; readonly email: string }
  /** Of the account signed in; `voted`: its vote shows. It may have one that could not be read. */
  | { readonly kind: 'account'; readonly email: string; readonly voted: boolean }
  /** Confirmed with its code. */
  | { readonly kind: 'read'; readonly email: string }
  /** The vote this browser holds stands; its email is not known. */
  | { readonly kind: 'kept' };

/** Another object once the page goes to another event, or an account signs in or out. */
export interface Voter {
  readonly eventId: string;
  /** The email of the account signed in; null also in an event that asks for no email. */
  readonly account: string | null;
}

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
 * Who votes, the email they give and the vote it has. In an event that asks for the email, whoever
 * is signed in is who votes, so that the page and the account menu are never of two people: all
 * starts anew as an account signs in or out, in whatever tab, and with nobody signed in any more
 * the email is asked for, whatever vote this browser holds. In an event that asks for none,
 * `vote` is this browser's and nothing is to be given. Must be created in an injection context.
 */
export class VoterEmail {
  readonly voter: Signal<Voter>;
  /**
   * False until it is known which account votes, if any, and its vote. It waits neither for the
   * event nor for this browser's vote.
   */
  readonly ready: Signal<boolean>;
  readonly shown: Signal<EmailShown>;
  /** What going on would replace: the email's or, until another is asked for, this browser's. */
  readonly vote: Signal<MyVote | null>;
  /** Why `give` could not go on; null once another email is typed. */
  readonly failure: Signal<EmailFailure | null>;

  private readonly api = inject(ApiClient);
  private readonly myVotes = inject(MyVotes);
  private readonly session = inject(Session);
  private readonly accountVote = resource({
    params: () => (this.voter().account === null ? undefined : this.voter()),
    loader: () => this.read(),
  });
  private readonly given: WritableSignal<Given>;
  private readonly failed: WritableSignal<Failed | null>;

  /** `asked`: the email in the field from the start; null to start with the one known, if any. */
  constructor(
    eventId: Signal<string>,
    browserVote: Signal<MyVote | null>,
    asked: Signal<string | null>,
    asksEmail: Signal<boolean>,
  ) {
    this.voter = computed<Voter>(
      () => ({
        eventId: eventId(),
        account: asksEmail() ? (this.session.account()?.email ?? null) : null,
      }),
      { equal: (one, other) => one.eventId === other.eventId && one.account === other.account },
    );
    this.ready = computed(() => {
      if (!asksEmail()) return true;
      if (this.session.account() === undefined && markedSignedIn()) return false;
      return this.voter().account === null || this.accountVote.hasValue();
    });
    this.given = linkedSignal<Voter, Given>({
      source: this.voter,
      computation: ({ eventId, account }, previous) => {
        const signedOut = previous?.source.eventId === eventId && account === null;
        const email = signedOut ? '' : account === null ? asked() : null;
        return email === null ? { kind: 'nothing' } : { kind: 'asked', email };
      },
    });
    this.failed = linkedSignal<Given, Failed | null>({
      source: this.given,
      computation: () => null,
    });
    this.vote = computed(() => {
      const given = this.given();
      if (given.kind === 'confirmed') return given.vote;
      if (this.voter().account !== null) {
        const read = this.accountVote.hasValue() ? this.accountVote.value() : null;
        return read?.kind === 'voted' ? read.vote : null;
      }
      return given.kind === 'nothing' ? browserVote() : null;
    });
    this.shown = computed<EmailShown>(() => {
      const given = this.given();
      const { account } = this.voter();
      if (account !== null) return { kind: 'account', email: account, voted: this.vote() !== null };
      if (given.kind === 'asked') return { kind: 'field', email: given.email };
      if (given.kind === 'confirmed') return { kind: 'read', email: given.email };
      return browserVote() === null ? { kind: 'field', email: '' } : { kind: 'kept' };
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

  /**
   * Asks for an email in the field, whatever was shown: another one, or `email` to correct it. The
   * account signed in is asked for none: its own is to be confirmed anew, and its vote no longer
   * shows.
   */
  ask(email = ''): void {
    if (this.voter().account === null) {
      this.given.set({ kind: 'asked', email });
      return;
    }
    this.accountVote.set({ kind: 'none' });
    this.given.set({ kind: 'nothing' });
  }

  /**
   * Confirms the email shown, which must be an address. Without a session of its account it sends a
   * code to it, for `confirm`. Null once somebody else votes, or the page has gone to another
   * event. Rejects with the API's error, which `failure` tells while the same voter votes: a code
   * that could not be sent rejects even after they have changed.
   */
  async give(): Promise<{ readonly kind: Confirmed } | CodeSent | null> {
    const shown = this.shown();
    if (this.given().kind === 'confirmed' || shown.kind === 'kept') return { kind: 'ready' };
    this.failed.set(null);
    if (shown.kind === 'account') {
      const kind = await this.confirmBySession(shown);
      if (kind !== 'ended') return kind && { kind };
    }
    const voter = this.voter();
    const email = codeEmailSchema.parse(shown.email);
    try {
      const resendAfterSeconds = await this.sendCode(email);
      return voter === this.voter() ? { kind: 'codeSent', email, resendAfterSeconds } : null;
    } catch (error) {
      if (voter === this.voter()) this.failed.set({ of: 'code', error });
      throw error;
    }
  }

  /** Sends a code, replacing the last one: answers the seconds until another may be asked. */
  async sendCode(email: string): Promise<number> {
    const { resendAfterSeconds } = await this.api.send(sendVoterCodeEndpoint, {
      params: { id: this.voter().eventId },
      body: { email },
    });
    return resendAfterSeconds;
  }

  /** Null once somebody else votes, or the page has gone to another event. */
  async confirm(email: string, code: string): Promise<Confirmed | null> {
    const voter = this.voter();
    const vote = await this.myVotes.confirmEmail(voter.eventId, email, code);
    if (voter !== this.voter()) return null;
    this.given.set({ kind: 'confirmed', email, vote });
    return vote === null ? 'ready' : 'found';
  }

  /** Once `give` or `confirm` has let the vote go on, where the email is asked for. */
  cast(vote: CastVoteBody): Promise<CastVote> {
    const { eventId, account } = this.voter();
    const given = this.given();
    if (account !== null) {
      return this.myVotes.cast(eventId, vote, { email: account, by: 'session' });
    }
    return given.kind === 'confirmed'
      ? this.myVotes.cast(eventId, vote, { email: given.email, by: 'code' })
      : this.myVotes.cast(eventId, vote);
  }

  read(): Promise<StoredVote> {
    const { eventId, account } = this.voter();
    return account === null
      ? this.myVotes.stored(eventId)
      : this.myVotes.ofAccount(eventId, account);
  }

  /**
   * Reads the vote that `cast` found sent from another device already. False when it cannot be
   * read: the email is then to be confirmed again, as a vote sent now would replace one the voter
   * has not seen.
   */
  async findVote(): Promise<boolean> {
    const voter = this.voter();
    const given = this.given();
    const vote = await this.voteFound(voter);
    if (voter === this.voter() && given.kind === 'confirmed') {
      if (vote) this.given.set({ ...given, vote });
      else this.ask(given.email);
    }
    return vote !== null;
  }

  /** The account's is confirmed again, for the next send to replace it. */
  private async voteFound({ eventId, account }: Voter): Promise<MyVote | null> {
    if (account !== null) {
      return this.myVotes.confirmBySession(eventId, account).catch(() => null);
    }
    const stored = await this.myVotes.stored(eventId);
    return stored.kind === 'voted' ? stored.vote : null;
  }

  /**
   * `ended`: the server knew no session any more, and the email shown is now in the field. Null as
   * `give`'s.
   */
  private async confirmBySession({
    email,
    voted,
  }: Extract<EmailShown, { kind: 'account' }>): Promise<Confirmed | 'ended' | null> {
    const voter = this.voter();
    try {
      const vote = await this.myVotes.confirmBySession(voter.eventId, email);
      if (voter !== this.voter()) return null;
      this.given.set({ kind: 'confirmed', email, vote });
      return vote === null || voted ? 'ready' : 'found';
    } catch (error) {
      if (voter !== this.voter()) return null;
      if (error instanceof HttpErrorResponse && error.status === 401) await this.session.refresh();
      const { eventId, account } = this.voter();
      if (voter === this.voter()) {
        this.failed.set({ of: 'confirmation', error });
        throw error;
      }
      if (eventId !== voter.eventId || account !== null) return null;
      this.type(email);
      return 'ended';
    }
  }
}
