import { HttpErrorResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import {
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
  /** It replaced a vote stored before this page sent any. */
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

interface HeldToken {
  readonly token: string;
  /**
   * There may be a vote to edit: a send may have carried the token (on this page, in another tab or
   * before a reload), or its email had a vote.
   */
  readonly sentBefore: boolean;
  /**
   * The email it has confirmed had no vote then: an edit would replace, unseen, the one another
   * device has sent since, which a cast is refused for.
   */
  readonly castFirst?: boolean;
}

/**
 * A vote is guarded by a token this browser creates and keeps per event before the first send, so a
 * retry, a double click or a reload after a lost answer sends the same token and the API stores one
 * vote. A token sent before may already hold a vote whose answer was lost: the vote is then edited,
 * so answers changed since are not dropped.
 */
@Service()
export class MyVotes {
  private readonly api = inject(ApiClient);
  private readonly used = new Map<string, HeldToken>();
  /** New tokens that a voter's email is being confirmed for: the browser holds another's. */
  private readonly confirming = new Map<string, string>();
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
    const token = link ?? this.used.get(eventId)?.token ?? readStored(eventId);
    if (token === null) return { kind: 'none' };
    try {
      const vote = await this.api.send(myVoteEndpoint, {
        params: { id: eventId },
        headers: { 'x-vote-token': token },
      });
      this.take(eventId, token);
      this.existing.add(eventId);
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
   * Confirms the email of a voter with the code sent to it, or without one with the session of its
   * account, and answers the vote the email has in the event (null: none). From then on the vote
   * sent is the email's. Until then the browser holds the vote it held.
   */
  async confirmEmail(eventId: string, email: string, code?: string): Promise<MyVote | null> {
    this.links.delete(eventId);
    let token = this.confirming.get(eventId) ?? (await this.tokenOf(eventId)).token;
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
    // From here on another tab may send it.
    this.used.set(eventId, { token, sentBefore: true, castFirst: vote === null });
    if (vote === null) this.existing.delete(eventId);
    else this.existing.add(eventId);
    return vote;
  }

  async cast(eventId: string, vote: CastVoteBody): Promise<CastVote> {
    const link = this.links.get(eventId);
    if (typeof link === 'string') {
      if (await this.edited(request(eventId, link, vote))) {
        this.take(eventId, link);
        this.existing.add(eventId);
        return { link: privateLink(eventId, link), updated: true };
      }
      this.links.set(eventId, null);
      await this.readUnshown(eventId);
    }
    const held =
      this.links.get(eventId) === null
        ? await this.afterUnknownLink(eventId, vote.name ?? '')
        : await this.tokenOf(eventId);
    const { token, sentBefore, castFirst } = held;
    this.used.set(eventId, { ...held, sentBefore: true });
    const sending = request(eventId, token, vote);
    if (castFirst || !sentBefore || !(await this.edited(sending))) {
      await this.api.send(castVoteEndpoint, sending);
      // An earlier send with this token may be stored by then, or still on its way: the cast
      // answers with it and keeps its answers, so they are replaced once more.
      if (sentBefore) await this.api.send(editVoteEndpoint, sending);
    }
    this.used.set(eventId, { token, sentBefore: true });
    return { link: privateLink(eventId, token), updated: this.existing.has(eventId) };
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
    this.used.set(eventId, { token, sentBefore: true });
  }

  private async unknownLink(eventId: string): Promise<StoredVote> {
    await this.readUnshown(eventId);
    return { kind: 'unknownLink' };
  }

  private async readUnshown(eventId: string): Promise<void> {
    const token = this.used.get(eventId)?.token ?? readStored(eventId);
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
  private async afterUnknownLink(eventId: string, name: string): Promise<HeldToken> {
    if (!this.unshown.has(eventId)) await this.readUnshown(eventId);
    const own = this.unshown.get(eventId);
    if (own?.token != null && own.name !== undefined && sameVoterName(own.name, name)) {
      this.links.delete(eventId);
      this.existing.add(eventId);
      return { token: own.token, sentBefore: true };
    }
    const token = newCapabilityToken();
    this.take(eventId, token);
    return { token, sentBefore: false };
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

  private async tokenOf(eventId: string): Promise<HeldToken> {
    const used = this.used.get(eventId);
    if (used !== undefined) return used;
    const chosen = await oneTabAtATime(storageKey(eventId), () => {
      // Another tab's token is shared, so two tabs voting at once store one vote; never one taken
      // from a private link, whose vote this page did not show.
      const stored = readStored(eventId);
      if (stored !== null && !fromLink(eventId, stored)) return { token: stored, sentBefore: true };
      const token = newCapabilityToken();
      store(eventId, token);
      return { token, sentBefore: false };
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
