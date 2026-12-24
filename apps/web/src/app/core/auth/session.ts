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

type SessionChange = 'signed-in' | 'signed-out';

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
    const destroyRef = inject(DestroyRef);
    const page = inject(DOCUMENT);
    const look = () => {
      if (!page.hidden && markedSignedIn()) void this.learn();
    };
    page.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    destroyRef.onDestroy(() => {
      page.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    });

    const tabs = this.otherTabs;
    if (!tabs) return;
    tabs.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (data === 'signed-out') {
        this.forget();
        look();
      }
      if (data === 'signed-in') this.asking = this.ask();
    };
    destroyRef.onDestroy(() => {
      tabs.close();
    });
  }

  async signedIn(): Promise<boolean> {
    await this.asking;
    if (!this.hasAnswer()) await (this.asking = this.ask());
    return !!this.known();
  }

  refresh(): Promise<void> {
    this.asking = this.ask();
    this.otherTabs?.postMessage('signed-in' satisfies SessionChange);
    return this.asking;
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

  private ended(): void {
    this.forget();
    this.managementTokens.forgetAll();
    removeSignedInMark();
    this.otherTabs?.postMessage('signed-out' satisfies SessionChange);
  }

  /**
   * What this tab alone keeps. The tab that signed out has already taken away what they share, and
   * one that slept hears it late: a new session may have been opened since.
   */
  private forget(): void {
    this.turn++;
    this.hasAnswer.set(true);
    this.managementTokens.forgetUnstored();
    this.known.set(null);
  }

  /**
   * A sign-in with Google tells no tab: it leaves the app, and may end at an assistant's own page.
   * Only an account found counts: without one, or without an answer, all stays as it was, for the
   * page's next request to say, in its own words, that the session ended.
   */
  private async learn(): Promise<void> {
    if (this.known() === undefined) return;
    const turn = this.turn;
    const found = await this.api.send(sessionEndpoint, { params: {} }).catch(() => null);
    if (!found || turn !== this.turn) return;
    this.turn++;
    this.hasAnswer.set(true);
    if (found.email !== this.known()?.email) this.known.set(found);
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
  }
}

function otherTabs(): BroadcastChannel | undefined {
  return typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
}
