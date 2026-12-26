import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, DestroyRef, Service, computed, inject, signal } from '@angular/core';
import {
  changeNameEndpoint,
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

/** Past it the question counts as not answered: what waits for it is left to go on. */
const QUESTION_LIMIT_MS = 10_000;

const CHANGE_TIME_LIMIT_MS = 20_000;

/**
 * The account signed in is asked to the API when the app starts: the cookie that holds the session
 * cannot be read by the page. A question the API could not answer counts as no session, and is
 * asked again the next time a page needs to know (`signedIn`), save in `learn`.
 */
@Service()
export class Session {
  private readonly api = inject(ApiClient);
  private readonly managementTokens = inject(ManagementTokens);

  private readonly known = signal<SignedInAccount | null | undefined>(undefined);
  /** The account signed in: `undefined` until the first question ends, `null` without a session. */
  readonly account = this.known.asReadonly();
  /** Names sent for an account without a settled one, each with its email, and not seen saved. */
  private readonly unconfirmed = signal<readonly SignedInAccount[]>([]);
  /**
   * The account's name, for a page that asks for it when there is none: empty also while the name
   * it has is one this tab sent and did not see saved, as the person may have corrected it since.
   */
  readonly settledName = computed<string>(() => {
    const account = this.known();
    const inDoubt = this.unconfirmed().some(
      ({ email, name }) => email === account?.email && name === account.name,
    );
    return account && !inDoubt ? account.name : '';
  });
  private readonly hasAnswer = signal(false);
  /** False while `account` is `undefined`, or `null` only because the API did not answer. */
  readonly answered = this.hasAnswer.asReadonly();

  /**
   * Goes up with each `ask`, each sign-out, each account learned and each name changed: what was
   * asked before them, and arrives after, may be about a session or a name already replaced.
   */
  private turn = 0;
  private looks = 0;
  private learning = Promise.resolve<SignedInAccount | null>(null);
  private onItsWay = false;
  private asking = this.ask();
  private readonly otherTabs = otherTabs();

  constructor() {
    const destroyRef = inject(DestroyRef);
    const page = inject(DOCUMENT);
    // A sign-in with Google tells no tab: it leaves the app, and may end at an assistant's page.
    const look = () => {
      if (page.hidden || !markedSignedIn()) return;
      if (this.known()) void this.learn();
      else if (!this.onItsWay) this.asking = this.ask();
    };
    page.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    destroyRef.onDestroy(() => {
      page.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      window.removeEventListener('online', look);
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
   * False when the server knew no session any more, which this browser then forgets
   * (`unlessEnded`). Rejects when the name was refused, or when neither the answer, within
   * `CHANGE_TIME_LIMIT_MS`, nor the account asked for then says it was saved.
   */
  async changeName(typed: string): Promise<boolean> {
    const name = typed.trim();
    this.unconfirmed.update((names) => names.filter((sent) => sent.name !== name));
    const turn = this.turn;
    let account: SignedInAccount | null;
    try {
      account = await this.unlessEnded(
        this.api.send(changeNameEndpoint, {
          params: {},
          body: { name },
          within: CHANGE_TIME_LIMIT_MS,
        }),
      );
    } catch (error) {
      const found = await this.learn();
      if (found?.name !== name) {
        const known = this.known();
        if (known && !this.settledName()) {
          this.unconfirmed.update((names) => [...names, { ...known, name }]);
        }
        throw error;
      }
      this.unconfirmed.set([]);
      return true;
    }
    if (account === null) return false;
    this.unconfirmed.set([]);
    if (turn === this.turn) {
      this.turn++;
      this.known.set(account);
    } else {
      await this.learn();
    }
    return true;
  }

  /**
   * As `changeName`, for the account of `email`, without a name, once it has asked who is signed
   * in: true also for a name found given elsewhere, which stays; false also for another account
   * found, given nothing. With no answer to that, the name is sent all the same, to whatever
   * account is signed in.
   */
  async giveName(name: string, email: string): Promise<boolean> {
    await this.learn();
    const known = this.known();
    if (known && known.email !== email) return false;
    return this.settledName() ? true : this.changeName(name);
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
   * it took over `CHANGE_TIME_LIMIT_MS`.
   */
  async deleteAccount(code: string): Promise<number | null> {
    const deleted = await this.unlessEnded(
      this.api.send(deleteAccountEndpoint, {
        params: {},
        body: { code },
        within: CHANGE_TIME_LIMIT_MS,
      }),
    );
    if (deleted === null) return null;
    this.ended();
    return deleted.events;
  }

  /**
   * Null when the server knew no session any more (`401`), which this browser then forgets as when
   * signing out. A `401` that arrives once the session was asked again, found again or forgotten
   * meanwhile rejects instead: it may be about a session already replaced (another tab signed in).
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
    this.onItsWay = false;
    this.hasAnswer.set(true);
    this.managementTokens.forgetUnstored();
    this.known.set(null);
  }

  /**
   * Takes the account as the server has it now. Only an account found counts: without one, or
   * without an answer, all stays as it was, for the page's next request to say, in its own words,
   * that the session ended. Answers the account taken, by this question or by the last `learn`
   * called meanwhile, or null.
   */
  private learn(): Promise<SignedInAccount | null> {
    this.learning = this.look();
    return this.learning;
  }

  private async look(): Promise<SignedInAccount | null> {
    const turn = this.turn;
    const look = ++this.looks;
    const found = await this.api
      .send(sessionEndpoint, { params: {}, within: QUESTION_LIMIT_MS })
      .catch(() => null);
    if (look !== this.looks) return this.learning;
    if (!found || turn !== this.turn) return null;
    this.turn++;
    this.hasAnswer.set(true);
    const known = this.known();
    if (found.email !== known?.email || found.name !== known.name) this.known.set(found);
    return found;
  }

  private async ask(): Promise<void> {
    const turn = ++this.turn;
    this.onItsWay = true;
    let account: SignedInAccount | null = null;
    let answered = true;
    try {
      account = await this.api.send(sessionEndpoint, { params: {}, within: QUESTION_LIMIT_MS });
    } catch {
      answered = false;
    }
    if (turn !== this.turn) return;
    this.onItsWay = false;
    this.hasAnswer.set(answered);
    this.known.set(account);
  }
}

function otherTabs(): BroadcastChannel | undefined {
  return typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
}
