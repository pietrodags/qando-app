import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, DestroyRef, Service, inject, signal } from '@angular/core';
import {
  deleteAccountEndpoint,
  sendDeletionCodeEndpoint,
  sessionEndpoint,
  signOutEndpoint,
  type SignedInAccount,
} from '@qando/contracts';
import { ApiClient } from '../api/api-client';
import { ManagementTokens } from './management-tokens';
import { markedSignedIn, removeSignedInMark } from './signed-in-mark';

/** What a tab tells the others: that it signed out, or the email of the account it learned of. */
type Told = 'signed-out' | { readonly signedInAs: string };

const CHANNEL = 'qando.session';

/** Past it the deletion rejects, so the dialog that waits for it can be left again. */
const DELETION_TIME_LIMIT_MS = 20_000;

/**
 * The account signed in is asked to the API when the app starts: the cookie that holds the session
 * cannot be read by the page. A question the API could not answer counts as no session, and is
 * asked again the next time a page needs to know (`signedIn`).
 */
@Service()
export class Session {
  private readonly api = inject(ApiClient);
  private readonly managementTokens = inject(ManagementTokens);

  private readonly known = signal<SignedInAccount | null | undefined>(undefined);
  /** The account signed in: `undefined` until the API first answers, `null` without a session. */
  readonly account = this.known.asReadonly();
  private readonly hasAnswer = signal(false);
  /**
   * False until the API first answers and while the last question got no answer (`account` is then
   * `null` all the same).
   */
  readonly answered = this.hasAnswer.asReadonly();

  /** Counts the questions and the sign-outs: only the answer to the last one is kept. */
  private turn = 0;
  private asking = this.ask();
  private readonly otherTabs = otherTabs();

  constructor() {
    const page = inject(DOCUMENT);
    // No tab learns of a sign-in with Google that leads straight to an assistant's own page.
    const toTheFront = () => {
      if (page.hidden || this.known() !== null || !markedSignedIn()) return;
      this.asking = this.ask();
    };
    page.addEventListener('visibilitychange', toTheFront);
    if (this.otherTabs) {
      this.otherTabs.onmessage = ({ data }: MessageEvent<Told>) => {
        this.hear(data);
      };
    }
    inject(DestroyRef).onDestroy(() => {
      this.turn++;
      page.removeEventListener('visibilitychange', toTheFront);
      this.otherTabs?.close();
    });
  }

  async signedIn(): Promise<boolean> {
    await this.asking;
    if (!this.hasAnswer()) await (this.asking = this.ask());
    return !!this.known();
  }

  refresh(): Promise<void> {
    return (this.asking = this.ask());
  }

  async signOut(): Promise<void> {
    await this.api.send(signOutEndpoint, { params: {} });
    this.ended();
  }

  /**
   * The seconds until another code may be asked; null when the server knew no session any more,
   * which this browser then forgets (`unlessEnded`).
   */
  async sendDeletionCode(): Promise<number | null> {
    const sent = await this.unlessEnded(this.api.send(sendDeletionCodeEndpoint, { params: {} }));
    return sent === null ? null : sent.resendAfterSeconds;
  }

  /**
   * Answers how many events went with the account, or null when the server knew no session any more
   * (it ended elsewhere, or an earlier try deleted the account and its answer was lost), forgotten
   * all the same. Rejects, with nothing forgotten, when it was not deleted, its answer was lost or
   * it took over `DELETION_TIME_LIMIT_MS`.
   */
  async deleteAccount(code: string): Promise<number | null> {
    const deleted = await this.unlessEnded(
      this.api.send(deleteAccountEndpoint, {
        params: {},
        body: { code },
        within: DELETION_TIME_LIMIT_MS,
      }),
    );
    if (deleted === null) return null;
    this.ended();
    return deleted.events;
  }

  /**
   * Null when the server knew no session any more (`401`), which this browser then forgets as when
   * signing out. A `401` that arrives once the session was asked again or forgotten meanwhile
   * rejects instead: it may be about a session already replaced (another tab signed in).
   */
  private async unlessEnded<T>(request: Promise<T>): Promise<T | null> {
    const turn = this.turn;
    try {
      return await request;
    } catch (error) {
      const ended = error instanceof HttpErrorResponse && error.status === 401;
      if (!ended || turn !== this.turn) throw error;
      this.ended();
      return null;
    }
  }

  private hear(told: Told): void {
    const account = this.known();
    if (told === 'signed-out') {
      // The mark is left: a tab that slept hears it late, perhaps with a new session open.
      this.forget();
    } else if (account !== undefined && account?.email !== told.signedInAs) {
      this.asking = this.ask();
    }
  }

  private ended(): void {
    this.forget();
    removeSignedInMark();
    this.otherTabs?.postMessage('signed-out' satisfies Told);
  }

  private forget(): void {
    this.turn++;
    this.hasAnswer.set(true);
    this.managementTokens.forgetAll();
    this.known.set(null);
  }

  private async ask(): Promise<void> {
    const turn = ++this.turn;
    let account: SignedInAccount | null = null;
    let answered = true;
    try {
      account = await this.api.send(sessionEndpoint, { params: {} });
    } catch {
      answered = false;
    }
    if (turn !== this.turn) return;
    this.hasAnswer.set(answered);
    this.known.set(account);
    if (account) this.otherTabs?.postMessage({ signedInAs: account.email } satisfies Told);
  }
}

function otherTabs(): BroadcastChannel | undefined {
  return typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
}
