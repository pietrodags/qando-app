import { HttpErrorResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import {
  accountVoteEndpoint,
  castVoteEndpoint,
  confirmEmailEndpoint,
  editVoteEndpoint,
  myVoteEndpoint,
  voteTokenSchema,
  type CastVoteBody,
  type MyVote,
} from '@qando/contracts';
import { sameVoterName } from '@qando/domain';
import { ApiClient, type ApiRequest } from '../../core/api/api-client';
import { apiError } from '../../core/api/api-resource';
import { newCapabilityToken } from '../../core/api/capability-token';

const storageKey = (eventId: string) => `qando.voteToken.${eventId}`;
const linkKey = (eventId: string) => `qando.voteToken.${eventId}.fromLink`;

export interface CastVote {
  /** `/vote/:id/my-vote#t=<token>`. */
  readonly link: string;
  /** It replaced a vote the voter knew of. */
  readonly updated: boolean;
}

export type StoredVote =
  | { readonly kind: 'voted'; readonly vote: MyVote }
  | { readonly kind: 'none' }
  /** The API could not answer (network, server, limit): there may be a vote or not. */
  | { readonly kind: 'unread' }
  /**
   * A private link, just opened, that holds no vote of the event (copied in part, or of another
   * event).
   */
  | { readonly kind: 'unknownLink' };

/**
 * A vote is guarded by a token this browser creates and keeps per event before the first send, so a
 * retry, a double click or a reload after a lost answer sends the same token and the API stores one
 * vote. The API says when it had one already (its answer was lost, or another tab sent it), which
 * is then edited: the answers sent last stand. Only a private link's vote and one the voter knows
 * of are edited at once.
 */
@Service()
export class MyVotes {
  private readonly api = inject(ApiClient);
  private readonly used = new Map<string, string>();
  /** New tokens that a voter's email is being confirmed for: the browser holds another's. */
  private readonly confirming = new Map<string, string>();
  /**
   * The tokens the sessions of accounts have confirmed an email for, by event and email. Never
   * stored: with the session ended, nothing in the browser leads to the account's vote.
   */
  private readonly ofAccounts = new Map<string, string>();
  /** The tokens whose vote the voter knows of: read, named or sent on this page. */
  private readonly existing = new Set<string>();
  /**
   * The private link this page was opened from, per event: its token until the page takes it,
   * `null` once it is found to hold no vote of the event.
   */
  private readonly links = new Map<string, string | null>();
  /**
   * Behind an unknown link: the token this browser held (if any) and its vote's name, read but
   * not shown (undefined when unread or anonymous).
   */
  private readonly unshown = new Map<string, { token: string | null; name: string | undefined }>();

  /**
   * The token of a private link opened on this page. Once it is found to hold a vote of the event
   * it replaces the one this browser held: the link just opened is the vote the voter means.
   */
  claim(eventId: string, token: string): void {
    this.links.set(eventId, voteTokenSchema.safeParse(token).success ? token : null);
  }

  /**
   * The vote this browser holds for the event, or the private link's. The page sends the token of
   * the vote it shows from then on, even if another tab stores another one. Unread, voting edits
   * the vote the token may hold, as after a lost answer.
   */
  async stored(eventId: string): Promise<StoredVote> {
    const link = this.links.get(eventId);
    if (link === null) return this.unknownLink(eventId);
    const token = link ?? this.used.get(eventId) ?? readStored(eventId);
    if (token === null) return { kind: 'none' };
    try {
      const vote = await this.api.send(myVoteEndpoint, {
        params: { id: eventId },
        headers: { 'x-vote-token': token },
      });
      this.take(eventId, token);
      this.existing.add(token);
      return { kind: 'voted', vote };
    } catch (error) {
      if (link === undefined) {
        this.take(eventId, token);
      } else if (error instanceof HttpErrorResponse && error.status === 403) {
        this.links.set(eventId, null);
        return this.unknownLink(eventId);
      }
      return error instanceof HttpErrorResponse && error.status === 403
        ? { kind: 'none' }
        : { kind: 'unread' };
    }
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
   * Confirms the email of the account signed in with its session, and answers the vote it has in
   * the event (null: none). The browser goes on holding the vote it held.
   */
  async confirmBySession(eventId: string, email: string): Promise<MyVote | null> {
    const token = this.tokenOfAccount(eventId, email);
    const { vote } = await this.api.send(confirmEmailEndpoint, {
      params: { id: eventId },
      headers: { 'x-vote-token': token },
      body: { email },
    });
    this.knows(token, vote);
    return vote;
  }

  /**
   * Confirms the email of a voter with the code sent to it, and answers the vote the email has in
   * the event (null: none). From then on the vote sent is the email's. Until then the browser holds
   * the vote it held.
   */
  async confirmEmail(eventId: string, email: string, code: string): Promise<MyVote | null> {
    this.links.delete(eventId);
    let token = this.confirming.get(eventId) ?? (await this.tokenOf(eventId));
    const confirm = () =>
      this.api.send(confirmEmailEndpoint, {
        params: { id: eventId },
        headers: { 'x-vote-token': token },
        body: { email, code },
      });
    const { vote } = await confirm().catch((error: unknown) => {
      if (!tokenTaken(error)) throw error;
      token = newCapabilityToken();
      this.confirming.set(eventId, token);
      return confirm();
    });
    this.confirming.delete(eventId);
    store(eventId, token);
    this.used.set(eventId, token);
    this.knows(token, vote);
    return vote;
  }

  /** `account`: the email the session confirmed; without it, the vote is the browser's. */
  async cast(eventId: string, vote: CastVoteBody, account?: string): Promise<CastVote> {
    if (account !== undefined) {
      return this.send(eventId, this.tokenOfAccount(eventId, account), vote);
    }
    const link = this.links.get(eventId);
    if (typeof link === 'string') {
      if (await this.edited(request(eventId, link, vote))) {
        this.take(eventId, link);
        this.existing.add(link);
        return { link: privateLink(eventId, link), updated: true };
      }
      this.links.set(eventId, null);
      await this.readUnshown(eventId);
    }
    const token =
      this.links.get(eventId) === null
        ? await this.afterUnknownLink(eventId, vote.name ?? '')
        : await this.tokenOf(eventId);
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

  private knows(token: string, vote: MyVote | null): void {
    if (vote === null) this.existing.delete(token);
    else this.existing.add(token);
  }

  private tokenOfAccount(eventId: string, email: string): string {
    const key = `${eventId} ${email}`;
    const token = this.ofAccounts.get(key) ?? newCapabilityToken();
    this.ofAccounts.set(key, token);
    return token;
  }

  /**
   * The token this page sends from now on. On a page opened from a private link it also becomes the
   * browser's, marked when it is the link's own.
   */
  private take(eventId: string, token: string): void {
    if (this.links.has(eventId)) {
      store(eventId, token, this.links.get(eventId) === token);
      this.links.delete(eventId);
    }
    this.used.set(eventId, token);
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
      const { name } = await this.api.send(myVoteEndpoint, {
        params: { id: eventId },
        headers: { 'x-vote-token': token },
      });
      this.unshown.set(eventId, { token, name });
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
  private async afterUnknownLink(eventId: string, name: string): Promise<string> {
    if (!this.unshown.has(eventId)) await this.readUnshown(eventId);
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

  private async tokenOf(eventId: string): Promise<string> {
    const used = this.used.get(eventId);
    if (used !== undefined) return used;
    const chosen = await oneTabAtATime(storageKey(eventId), () => {
      // Another tab's token is shared, so two tabs voting at once store one vote; never one taken
      // from a private link, whose vote this page did not show.
      const stored = readStored(eventId);
      if (stored !== null && !fromLink(eventId, stored)) return stored;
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
  try {
    return localStorage.getItem(storageKey(eventId));
  } catch {
    return null;
  }
}

function store(eventId: string, token: string, linked = false): void {
  try {
    // The mark first: a token from a link is never stored without it.
    if (linked) localStorage.setItem(linkKey(eventId), token);
    else localStorage.removeItem(linkKey(eventId));
    localStorage.setItem(storageKey(eventId), token);
  } catch {
    // Private windows and blocked site data refuse it: `used` keeps it.
  }
}

function fromLink(eventId: string, token: string): boolean {
  try {
    return localStorage.getItem(linkKey(eventId)) === token;
  } catch {
    return false;
  }
}
