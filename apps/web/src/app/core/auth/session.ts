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
import { lastSignOut, rememberSignOut, setSignOutAsked, signOutAsked } from './last-sign-out';
import { ManagementTokens } from './management-tokens';
import { markedSignedIn, removeSignedInMark } from './signed-in-mark';

/**
 * `signing-out`: the person has asked to sign out or to delete the account, and it is not answered
 * yet. `expired`: a request found that the session had already ended.
 */
type SessionChange = 'signed-in' | 'signing-out' | SessionEnd;

type SessionEnd = 'signed-out' | 'expired';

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
  /**
   * Names that could not be seen saved, and may be, each with the email of the account it was sent
   * for, which had no settled name then. Only a sending seen saved clears them: one found by any
   * other question stays in doubt.
   */
  private readonly unconfirmed = signal<readonly SignedInAccount[]>([]);
  /**
   * The account's name, for a page that asks for it when there is none: empty also while it is one
   * of `unconfirmed`, as the person may have corrected it since.
   */
  readonly settledName = computed<string>(() => {
    const account = this.known();
    return account && !this.inDoubt(account) ? account.name : '';
  });
  private readonly hasAnswer = signal(false);
  /** False while `account` is `undefined`, or `null` only because the API did not answer. */
  readonly answered = this.hasAnswer.asReadonly();
  private readonly signOutCount = signal(0);
  /**
   * Grows as the person asks to end the session, signing out or deleting the account, here or in
   * another tab, and again once it has ended: a session found ended meanwhile did not expire.
   */
  readonly signOuts = this.signOutCount.asReadonly();
  private readonly signOutDoneCount = signal(0);
  /** Grows once each has ended the session: what the page holds of the person goes with it. */
  readonly signOutsDone = this.signOutDoneCount.asReadonly();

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
    // A page the browser gives back as it was left, on going back to it, may have missed what the
    // other tabs said meanwhile.
    let lastSeen: string | null = null;
    const leave = () => {
      lastSeen = lastSignOut();
    };
    const comeBack = ({ persisted }: PageTransitionEvent) => {
      if (!persisted || lastSignOut() === lastSeen) return;
      this.forget('signed-out');
      look();
    };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', comeBack);
    destroyRef.onDestroy(() => {
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', comeBack);
      page.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      window.removeEventListener('online', look);
    });

    const tabs = this.otherTabs;
    if (!tabs) return;
    tabs.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (data === 'signing-out') this.countSignOut();
      if (data === 'signed-out' || data === 'expired') {
        this.forget(data);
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
    await this.signingOut(() => this.api.send(signOutEndpoint, { params: {} }));
    this.ended('signed-out');
  }

  /**
   * False when the server knew no session any more, which this browser then forgets
   * (`unlessEnded`). Rejects when the name was refused, or could not be seen saved, which it may be
   * all the same.
   */
  async changeName(typed: string): Promise<boolean> {
    return (await this.sendName(typed.trim())) !== null;
  }

  /**
   * As `changeName`, for the account the page shows, whose name is not settled, and for no other:
   * true also when the server answers that it was given another name elsewhere, which stays; false
   * also when that account is no longer the one signed in by the time of the answer.
   */
  async giveName(typed: string, shown: SignedInAccount): Promise<boolean> {
    const account = await this.sendName(typed.trim(), shown);
    if (account?.email !== shown.email || this.known()?.email !== shown.email) return false;
    // Its name is one this tab sent and could not see saved: the person has typed another.
    return this.inDoubt(account) ? this.giveName(typed, account) : true;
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
      this.signingOut(() =>
        this.api.send(deleteAccountEndpoint, {
          params: {},
          body: { code },
          within: CHANGE_TIME_LIMIT_MS,
        }),
      ),
    );
    if (deleted === null) return null;
    this.ended('signed-out');
    return deleted.events;
  }

  /**
   * The account as the server answered it, or as it was found once that answer was lost: `account`
   * may hold another by then. Null, and rejects, when `changeName` answers false and rejects.
   */
  private async sendName(name: string, ifStill?: SignedInAccount): Promise<SignedInAccount | null> {
    const before = this.known();
    const sentTo = ifStill ?? before;
    const settled = this.settledName() !== '';
    const doubt = () => {
      if (sentTo && !settled) this.unconfirmed.update((names) => [...names, { ...sentTo, name }]);
    };
    const turn = this.turn;
    let account: SignedInAccount | null;
    try {
      account = await this.unlessEnded(
        this.api.send(changeNameEndpoint, {
          params: {},
          body: { name, ifStill },
          within: CHANGE_TIME_LIMIT_MS,
        }),
      );
    } catch (error) {
      const found = await this.learn();
      doubt();
      if (found?.name !== name) throw error;
      this.confirm(found);
      return found;
    }
    if (account === null) return null;
    if (turn === this.turn) {
      this.turn++;
      this.known.set(account);
    } else if (!(await this.learn())) {
      const known = this.known();
      // As it was before the sending, it says nothing: a question may still be on its way.
      const saved = known !== before && same(known, account);
      if (known?.email === account.email && !saved) {
        doubt();
        throw new Error('The name of the account could not be checked');
      }
    }
    if (account.name === name) this.confirm(account);
    return account;
  }

  private confirm({ email }: SignedInAccount): void {
    this.unconfirmed.update((names) => names.filter((sent) => sent.email !== email));
  }

  private inDoubt(account: SignedInAccount): boolean {
    return this.unconfirmed().some((sent) => same(sent, account));
  }

  /**
   * Null when the server knew no session any more (`401`), which this browser then forgets. A `401`
   * that arrives once the session was asked again, found again or forgotten meanwhile rejects
   * instead: it may be about a session already replaced (another tab signed in).
   */
  private async unlessEnded<T>(request: Promise<T>): Promise<T | null> {
    const turn = this.turn;
    try {
      return await request;
    } catch (error) {
      const ended = error instanceof HttpErrorResponse && error.status === 401;
      if (!ended || turn !== this.turn) throw error;
      this.ended(signOutAsked() ? 'signed-out' : 'expired');
      return null;
    }
  }

  private async signingOut<T>(send: () => Promise<T>): Promise<T> {
    const askedBefore = signOutAsked();
    setSignOutAsked(true);
    // Before it is sent: what the server refuses because of it may be answered first.
    this.countSignOut();
    this.otherTabs?.postMessage('signing-out' satisfies SessionChange);
    try {
      return await send();
    } catch (error) {
      // A try before this one, whose answer was lost, may still end the session.
      if (!askedBefore && refused(error)) setSignOutAsked(false);
      throw error;
    }
  }

  private countSignOut(): void {
    this.signOutCount.update((count) => count + 1);
  }

  private ended(how: SessionEnd): void {
    this.forget(how);
    if (how === 'signed-out') rememberSignOut();
    this.managementTokens.forgetStored();
    removeSignedInMark();
    this.otherTabs?.postMessage(how satisfies SessionChange);
  }

  /**
   * What this tab alone keeps. The tab that signed out has already taken away what they share, and
   * one that slept hears it late: a new session may have been opened since.
   */
  private forget(how: SessionEnd): void {
    if (how === 'signed-out') {
      this.countSignOut();
      this.signOutDoneCount.update((count) => count + 1);
    }
    this.turn++;
    this.onItsWay = false;
    this.hasAnswer.set(true);
    this.managementTokens.forgetInThisTab();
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
    if (!same(this.known(), found)) this.known.set(found);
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
    if (answered && !account && signOutAsked()) {
      this.ended('signed-out');
      return;
    }
    // What was asked for an earlier sign-in, if anything, says nothing of this one.
    if (account && !signOutAsked()) setSignOutAsked(false);
    this.onItsWay = false;
    this.hasAnswer.set(answered);
    this.known.set(account);
  }
}

/** Whether the server itself said no: another answer, or none, does not tell what it did. */
function refused(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse) || error.status === 401) return false;
  return Math.floor(error.status / 100) === 4;
}

function same(one: SignedInAccount | null | undefined, other: SignedInAccount): boolean {
  return one?.email === other.email && one.name === other.name;
}

function otherTabs(): BroadcastChannel | undefined {
  return typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
}
