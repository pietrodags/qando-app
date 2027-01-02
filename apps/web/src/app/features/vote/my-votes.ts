import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Service, inject } from '@angular/core';
import { voteTokenSchema } from '@qando/contracts';
import {
  accountVoteEndpoint,
  castVoteEndpoint,
  confirmEmailEndpoint,
  editVoteEndpoint,
  myVoteEndpoint,
  publicEventEndpoint,
  type CastVoteBody,
  type ListedVoter,
  type MyVote,
} from '@qando/contracts/public-events';
import { sameVoterName } from '@qando/domain';
import { ApiClient, type ApiRequest } from '../../core/api/api-client';
import { apiError } from '../../core/api/api-resource';
import { newCapabilityToken } from '../../core/api/capability-token';

const storageKey = (eventId: string) => `qando.voteToken.${eventId}`;
/** The last private link's, there also once a token made here takes its place (`opened`). */
const linkKey = (eventId: string) => `qando.voteToken.${eventId}.fromLink`;
const sessionKey = (eventId: string) => `qando.voteToken.${eventId}.toSession`;
const openedKey = (eventId: string) => `qando.voteToken.${eventId}.opened`;

export interface CastVote {
  /** `/vote/:id/my-vote#t=<token>`. */
  readonly link: string;
  /** It replaced a vote the voter knew of. */
  readonly updated: boolean;
}

/**
 * The vote of one email in an event, under a token of its own. Once confirmed, whoever has this
 * object votes as that email with no other proof: it must go as somebody else is to vote, or
 * another email is asked for.
 */
export interface EmailVote {
  /** The vote the email has in the event; null: none. Without `code`, by the session. */
  confirm(code?: string): Promise<MyVote | null>;
  /** Once confirmed: another device may have sent one since. */
  read(): Promise<MyVote | null>;
  cast(vote: CastVoteBody): Promise<CastVote>;
}

export interface HeldVote {
  readonly token: string;
  readonly vote: MyVote;
}

export type StoredVote =
  | { readonly kind: 'voted'; readonly vote: MyVote }
  /** None yet, by the link of somebody on the event's list of who votes. */
  | { readonly kind: 'listed'; readonly name: string }
  | { readonly kind: 'none' }
  /** The API could not answer (network, server, limit): there may be a vote or not. */
  | { readonly kind: 'unread'; readonly error?: unknown }
  /**
   * A private link, just opened, of no vote of the event and of nobody on its list (copied in part,
   * or of another event).
   */
  | { readonly kind: 'unknownLink' };

interface Opened {
  readonly token: string;
  readonly held: MyVote | ListedVoter | null;
}

/**
 * A vote is guarded by a token that this browser keeps per event: that of a private link opened in
 * it or else a new one, stored before the first send, so a retry, a double click or a reload after
 * a lost answer sends the same token and the API stores one vote. The API says when it had one
 * already (its answer was lost, or it was sent from elsewhere), which is then edited: the answers
 * sent last stand. Only a vote the voter knows of is edited at once.
 * An account's token is kept nowhere (`bySession`): after a reload, only the API's one vote for
 * each email keeps its vote single.
 */
@Service()
export class MyVotes {
  private readonly api = inject(ApiClient);
  private readonly used = new Map<string, string>();
  /** The tokens whose vote the voter knows of: read, named or sent on this page. */
  private readonly existing = new Set<string>();
  /**
   * The tokens left to a session that this page knows of: the storage says so no more once another
   * tab replaces the token, and never where the browser refuses it.
   */
  private readonly left = new Set<string>();
  /** Tokens that this page took from a private link: no mark of them where storage is refused. */
  private readonly fromLinks = new Set<string>();
  /** Tokens of a private link that could not be read: each is asked for again before it is sent. */
  private readonly unread = new Set<string>();
  /**
   * The private link this page was opened from, per event: its token until the page takes it,
   * `null` once it is found to be of no vote of the event and of nobody on its list. Read with
   * `linkOf`: the tab keeps the token too, as it is no longer in the address when the page is
   * loaded again.
   */
  private readonly links = new Map<string, string | null>();
  /**
   * Behind an unknown link: the token this browser held (if any) and its vote's name, read but
   * not shown (undefined when unread or anonymous).
   */
  private readonly unshown = new Map<string, { token: string | null; name: string | undefined }>();

  constructor() {
    // Another tab takes the vote out of the browser as its account sends it again.
    const takenOut = ({ key, newValue }: StorageEvent): void => {
      for (const eventId of this.used.keys()) {
        if (key === storageKey(eventId) && newValue === null) this.used.delete(eventId);
      }
    };
    window.addEventListener('storage', takenOut);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('storage', takenOut);
    });
  }

  /**
   * The token of a private link opened on this page. Once it is found to be of a vote of the event,
   * or of somebody on its list, it replaces the one this browser held: the link just opened is the
   * vote the voter means.
   */
  claim(eventId: string, token: string): void {
    this.setLink(eventId, voteTokenSchema.safeParse(token).success ? token : null);
  }

  /** True until the page takes the link's vote (`stored`); it may go on so after one with none. */
  openedByLink(eventId: string): boolean {
    return this.linkOf(eventId) !== undefined;
  }

  /**
   * The vote this browser holds, never a private link's not yet taken, for a page that may not
   * send it again: rejects when it is unread.
   */
  async held(eventId: string): Promise<HeldVote | null> {
    const token = this.used.get(eventId) ?? readStored(eventId);
    if (token === null) return null;
    const vote = await this.voteOf(eventId, token);
    return vote && { token, vote };
  }

  /** Whether this browser holds a token for the event, with a vote or not. */
  holds(eventId: string): boolean {
    return this.used.has(eventId) || readStored(eventId) !== null;
  }

  /**
   * The event's owner is signed in here: if the vote this browser holds is the organizer's, their
   * session opens it from now on, and `stored` finds it no more until its private link is opened
   * again. Any other vote stays as it was.
   */
  leaveToSession(eventId: string): void {
    const [used, stored] = [this.used.get(eventId), readStored(eventId)];
    if (used !== undefined) this.left.add(used);
    if (stored !== null) mark(sessionKey(eventId), stored);
    // Whoever votes here next is not to be told of a private link that held no vote.
    if (this.links.get(eventId) === null) this.links.delete(eventId);
  }

  /**
   * The vote this browser holds for the event, or the private link's. The page sends the token of
   * the vote it shows from then on, even if another tab stores another one. Unread, voting edits
   * the vote the token may hold, as after a lost answer; one left to a session, or taken from a
   * private link, is asked for again, and voting fails while nothing tells whose it is. Rejects
   * while the vote of a private link just opened cannot be read: nobody may vote until asking again
   * answers.
   */
  async stored(eventId: string): Promise<StoredVote> {
    const link = this.linkOf(eventId);
    if (link === null) return this.unknownLink(eventId);
    const token = link ?? readStored(eventId) ?? this.used.get(eventId) ?? null;
    if (token === null) return { kind: 'none' };
    // Opened again by its private link, in whatever tab, it is the browser's.
    if (readStored(eventId) === token && !marked(sessionKey(eventId), token))
      this.left.delete(token);
    const left = link === undefined && this.isLeft(eventId, token);
    const linked = this.fromLinks.has(token) || marked(linkKey(eventId), token);
    // Whoever knew of its vote on this page may have gone with the session.
    if (left) this.existing.delete(token);
    let opened: Opened;
    try {
      opened =
        link === undefined
          ? await this.opened(eventId, token)
          : { token, held: await this.heldBy(eventId, token) };
    } catch (error) {
      if (link !== undefined) throw error;
      if (linked) this.unread.add(token);
      this.take(eventId, token);
      return { kind: 'unread', error };
    }
    this.unread.delete(token);
    const { held } = opened;
    if (held === null && link !== undefined) {
      this.setLink(eventId, null);
      return this.unknownLink(eventId);
    }
    // Whoever has a private link could open and change a vote sent with its token.
    if ((linked && held === null) || (left && opensTheirs(held))) {
      this.used.delete(eventId);
      return { kind: 'none' };
    }
    this.take(eventId, opened.token);
    if (held === null) return { kind: 'none' };
    if (held.votes === null) return { kind: 'listed', name: held.name };
    this.existing.add(opened.token);
    return { kind: 'voted', vote: held };
  }

  /**
   * The vote of the account signed in. `unread` also when the session is of another account by now,
   * which another tab has signed in.
   */
  async ofAccount(eventId: string, email: string): Promise<StoredVote> {
    try {
      const read = await this.api.send(accountVoteEndpoint, { params: { id: eventId } });
      if (read.email !== email) return { kind: 'unread' };
      return read.vote === null ? { kind: 'none' } : { kind: 'voted', vote: read.vote };
    } catch {
      return { kind: 'unread' };
    }
  }

  /**
   * Of an email confirmed by its code, for the token of the time it was asked for. The browser
   * holds the token only once the email has a vote, found or as it is sent: until then it goes on
   * holding the vote of whoever voted here before.
   */
  byCode(eventId: string, email: string, token: string): EmailVote {
    return {
      confirm: async (code) => {
        this.forgetLink(eventId);
        const vote = await this.confirm(eventId, token, email, code);
        if (vote !== null) this.hold(eventId, token);
        return vote;
      },
      read: () => this.read(eventId, token),
      cast: (vote) => {
        this.hold(eventId, token);
        return this.send(eventId, token, vote);
      },
    };
  }

  /**
   * Of the account signed in, confirmed by its session. The browser goes on holding the vote of
   * somebody else, but one that this very email had sent with a code goes from it as it is sent
   * again: it would show once the session has ended.
   */
  bySession(eventId: string, email: string): EmailVote {
    const token = newCapabilityToken();
    let own: string[] = [];
    return {
      confirm: async () => {
        own = await this.heldOf(eventId, email);
        return this.confirm(eventId, token, email);
      },
      read: () => this.read(eventId, token),
      cast: (vote) => {
        for (const held of own) this.release(eventId, held);
        return this.send(eventId, token, vote);
      },
    };
  }

  /** Only once `stored` has answered. */
  async cast(eventId: string, vote: CastVoteBody): Promise<CastVote> {
    const token =
      this.links.get(eventId) === null
        ? this.afterUnknownLink(eventId, vote.name ?? '')
        : await this.ownToken(eventId);
    return this.send(eventId, token, vote);
  }

  private async send(eventId: string, token: string, vote: CastVoteBody): Promise<CastVote> {
    const sending = request(eventId, token, vote);
    const updated = this.existing.has(token);
    if (!updated || !(await this.edited(sending))) {
      const { repeated } = await this.api.send(castVoteEndpoint, sending);
      if (repeated) await this.api.send(editVoteEndpoint, sending);
    }
    this.existing.add(token);
    return { link: privateLink(eventId, token), updated };
  }

  private async confirm(
    eventId: string,
    token: string,
    email: string,
    code?: string,
  ): Promise<MyVote | null> {
    const { vote } = await this.api.send(confirmEmailEndpoint, {
      params: { id: eventId },
      headers: { 'x-vote-token': token },
      body: code === undefined ? { email } : { email, code },
    });
    if (vote === null) this.existing.delete(token);
    else this.existing.add(token);
    return vote;
  }

  /**
   * What the browser's token opens. One made here votes for nobody in an event with a list: if it
   * took the place of a private link, the browser's is still that link, but never the organizer's,
   * which may have been left to their session.
   */
  private async opened(eventId: string, token: string): Promise<Opened> {
    const held = await this.heldBy(eventId, token);
    const link = held === null ? read(linkKey(eventId)) : null;
    if (link === null || link === token) return { token, held };
    const event = await this.api.send(publicEventEndpoint, { params: { id: eventId } });
    if (!event.hasVoterList) return { token, held };
    const before = await this.heldBy(eventId, link);
    return opensTheirs(before) ? { token, held } : { token: link, held: before };
  }

  private async voteOf(eventId: string, token: string): Promise<MyVote | null> {
    const held = await this.heldBy(eventId, token);
    return held === null || held.votes === null ? null : held;
  }

  private async heldBy(eventId: string, token: string): Promise<MyVote | ListedVoter | null> {
    try {
      return await this.api.send(myVoteEndpoint, {
        params: { id: eventId },
        headers: { 'x-vote-token': token },
      });
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 403) return null;
      throw error;
    }
  }

  private async read(eventId: string, token: string): Promise<MyVote | null> {
    const vote = await this.voteOf(eventId, token);
    if (vote !== null) this.existing.add(token);
    return vote;
  }

  /**
   * The tokens of the email's vote that the browser holds: the page's, and the one another tab may
   * have stored since. One with no vote is dropped: a code may have confirmed it for this email,
   * whose vote it would then show.
   */
  private async heldOf(eventId: string, email: string): Promise<string[]> {
    const own: string[] = [];
    for (const token of new Set([this.used.get(eventId), readStored(eventId)])) {
      if (!token) continue;
      if (!this.existing.has(token) && (await this.voteOf(eventId, token)) === null) {
        this.release(eventId, token);
      } else if (await this.isOf(eventId, token, email)) own.push(token);
    }
    return own;
  }

  private async isOf(eventId: string, token: string, email: string): Promise<boolean> {
    try {
      await this.confirm(eventId, token, email);
      return true;
    } catch (error) {
      if (tokenTaken(error)) return false;
      throw error;
    }
  }

  private hold(eventId: string, token: string): void {
    store(eventId, token);
    this.used.set(eventId, token);
  }

  private release(eventId: string, token: string): void {
    if (this.used.get(eventId) === token) this.used.delete(eventId);
    if (readStored(eventId) === token) removeStored(eventId);
  }

  /**
   * The token this page sends from now on. On a page opened from a private link it also becomes the
   * browser's, marked when it is the link's own.
   */
  private take(eventId: string, token: string): void {
    const link = this.linkOf(eventId);
    if (link !== undefined) {
      store(eventId, token, link === token);
      if (link === token) this.fromLinks.add(token);
      this.left.delete(token);
      this.forgetLink(eventId);
    }
    this.used.set(eventId, token);
  }

  private linkOf(eventId: string): string | null | undefined {
    const link = this.links.get(eventId);
    return link === undefined ? (readOpened(eventId) ?? undefined) : link;
  }

  private setLink(eventId: string, link: string | null): void {
    this.links.set(eventId, link);
    keepOpened(eventId, link);
  }

  private forgetLink(eventId: string): void {
    this.links.delete(eventId);
    keepOpened(eventId, null);
  }

  private async unknownLink(eventId: string): Promise<StoredVote> {
    await this.readUnshown(eventId);
    return { kind: 'unknownLink' };
  }

  private async readUnshown(eventId: string): Promise<void> {
    const token = this.used.get(eventId) ?? readStored(eventId);
    this.unshown.set(eventId, { token, name: undefined });
    if (token === null) return;
    try {
      const vote = await this.voteOf(eventId, token);
      this.unshown.set(eventId, { token, name: vote?.name });
    } catch {
      // Unread, it is never edited: the vote is cast anew.
    }
  }

  /**
   * The token of the first send behind an unknown link: the browser's own when the voter typed
   * its name again (none on anonymous events), a new one otherwise, which the browser takes. A
   * token another tab stored meanwhile is never taken: nothing tells whose vote it holds. Two
   * tabs voting at once behind the same link may then cast two votes (accepted: never an
   * overwrite of a vote the voter did not see).
   */
  private afterUnknownLink(eventId: string, name: string): string {
    const own = this.unshown.get(eventId);
    if (own?.token != null && own.name !== undefined && sameVoterName(own.name, name)) {
      this.links.delete(eventId);
      this.used.set(eventId, own.token);
      this.existing.add(own.token);
      return own.token;
    }
    const token = newCapabilityToken();
    this.take(eventId, token);
    return token;
  }

  /** False when the token holds no vote (403): it must be cast. */
  private async edited(request: ApiRequest<typeof editVoteEndpoint>): Promise<boolean> {
    try {
      await this.api.send(editVoteEndpoint, request);
      return true;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 403) return false;
      throw error;
    }
  }

  private isLeft(eventId: string, token: string): boolean {
    if (marked(sessionKey(eventId), token)) this.left.add(token);
    return this.left.has(token);
  }

  /**
   * `tokenOf`, or a token of whoever votes here when that one is of the organizer's vote, left to
   * their session, or of a private link that opens nothing, and this page does not show it.
   */
  private async ownToken(eventId: string): Promise<string> {
    const token = await this.tokenOf(eventId);
    const left = this.isLeft(eventId, token);
    if (!this.unread.has(token) && (!left || this.existing.has(token))) return token;
    const held = await this.heldBy(eventId, token);
    if (held !== null && !(left && opensTheirs(held))) return token;
    this.used.delete(eventId);
    return this.tokenOf(eventId, token);
  }

  private async tokenOf(eventId: string, theirs?: string): Promise<string> {
    const used = this.used.get(eventId);
    if (used !== undefined) return used;
    const chosen = await oneTabAtATime(storageKey(eventId), () => {
      // Another tab's token is shared, so two tabs voting at once store one vote; never one taken
      // from a private link, whose vote this page did not show.
      const stored = readStored(eventId);
      const shared = stored !== theirs && stored !== null && !marked(linkKey(eventId), stored);
      if (shared) return stored;
      const token = newCapabilityToken();
      store(eventId, token);
      return token;
    });
    this.used.set(eventId, chosen);
    return chosen;
  }
}

function request(eventId: string, token: string, vote: CastVoteBody) {
  return { params: { id: eventId }, headers: { 'x-vote-token': token }, body: vote };
}

/**
 * Whether a token that may have been left to a session is the organizer's. One whose vote has gone
 * counts as theirs: the private link of whoever voted next with it would be their old one.
 */
function opensTheirs(held: MyVote | ListedVoter | null): boolean {
  return held === null || (held.votes !== null && held.byOrganizer === true);
}

function tokenTaken(error: unknown): boolean {
  const refused = apiError(confirmEmailEndpoint, error);
  if (refused?.status !== 400 || refused.body.error.code !== 'VALIDATION_FAILED') return false;
  return refused.body.error.details.some(({ code }) => code === 'VOTE_TOKEN_TAKEN');
}

function privateLink(eventId: string, token: string): string {
  return `/vote/${eventId}/my-vote#t=${token}`;
}

/**
 * Where Web Locks are missing or the browser refuses them (an isolated frame, some privacy
 * settings), `read` runs at once. It must never throw: a rejection then always comes from the lock.
 */
async function oneTabAtATime<T>(name: string, read: () => T): Promise<T> {
  if (!('locks' in navigator)) return read();
  try {
    return await navigator.locks.request(name, read);
  } catch {
    return read();
  }
}

function readStored(eventId: string): string | null {
  return read(storageKey(eventId));
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(eventId: string, token: string, linked = false): void {
  try {
    // The mark first: a token from a link is never stored without it.
    if (linked) localStorage.setItem(linkKey(eventId), token);
    localStorage.removeItem(sessionKey(eventId));
    localStorage.setItem(storageKey(eventId), token);
  } catch {
    // Private windows and blocked site data refuse it: `used` keeps it.
  }
}

function removeStored(eventId: string): void {
  try {
    localStorage.removeItem(linkKey(eventId));
    localStorage.removeItem(sessionKey(eventId));
    localStorage.removeItem(storageKey(eventId));
  } catch {
    // Refused as in `store`, which then stored nothing either.
  }
}

function readOpened(eventId: string): string | null {
  try {
    return sessionStorage.getItem(openedKey(eventId));
  } catch {
    return null;
  }
}

function keepOpened(eventId: string, token: string | null): void {
  try {
    if (token === null) sessionStorage.removeItem(openedKey(eventId));
    else sessionStorage.setItem(openedKey(eventId), token);
  } catch {
    // Refused as in `store`: the link is known until the page is loaded again.
  }
}

function mark(key: string, token: string): void {
  try {
    localStorage.setItem(key, token);
  } catch {
    // Storage that is full: the token stays unmarked.
  }
}

function marked(key: string, token: string): boolean {
  return read(key) === token;
}
