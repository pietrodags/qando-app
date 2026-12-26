import { Service } from '@angular/core';
import { newCapabilityToken } from '../api/capability-token';
import { markedSignedIn } from './signed-in-mark';

const KEY_PREFIX = 'qando.managementToken.';

const SENT_KEY = 'qando.sentEvent';

interface SentEvent {
  readonly token: string;
  readonly event: string;
  readonly account: string;
}

export type SessionEnd = 'signed-out' | 'expired';

/**
 * One token per event created in this browser or opened from a management link that carries one. A
 * browser that refuses its storage (blocked site data) keeps them for the page alone. Signing out
 * forgets them all, so a shared computer keeps no way into anyone's events.
 */
@Service()
export class ManagementTokens {
  private readonly unstored = new Map<string, string>();
  private sent = storedSent();
  private readonly awaited = new Set<string>();

  constructor() {
    // Another tab may have signed out while this one was not there to hear it.
    if (!markedSignedIn()) this.forgetSent();
  }

  keep(eventId: string, token: string): void {
    try {
      localStorage.setItem(KEY_PREFIX + eventId, token);
      this.unstored.delete(eventId);
    } catch {
      this.unstored.set(eventId, token);
    }
  }

  /**
   * The token to create `event` with, for the account of that email: the same one while the same
   * event is sent again, as an answer lost on the way may be of an event created.
   */
  toSend(event: string, account: string): string {
    if (this.sent?.event !== event || this.sent.account !== account) {
      this.sent = { token: newCapabilityToken(), event, account };
    }
    const { token } = this.sent;
    this.awaited.add(token);
    try {
      sessionStorage.setItem(SENT_KEY, JSON.stringify(this.sent));
    } catch {
      // Sent again after a reload, it is another event.
    }
    return token;
  }

  /** For the answer to an event sent: keeps nothing when the session it was sent in has ended. */
  keepSent(eventId: string, token: string): void {
    // The mark goes before this tab hears that another one has signed out.
    if (this.awaited.has(token) && markedSignedIn()) this.keep(eventId, token);
  }

  /** The next event sent takes a token of its own, even the same event. */
  forgetSent(): void {
    this.sent = null;
    try {
      sessionStorage.removeItem(SENT_KEY);
    } catch {
      // A storage that refuses to be used kept nothing.
    }
  }

  of(eventId: string): string | null {
    return this.unstored.get(eventId) ?? stored(eventId);
  }

  /**
   * What this tab alone holds; `keepSent` then keeps nothing of what is still to be answered. The
   * event last sent may be sent again after a session that expired, with its token.
   */
  forgetInThisTab(end: SessionEnd): void {
    this.unstored.clear();
    this.awaited.clear();
    if (end === 'signed-out') this.forgetSent();
  }

  /** What the tabs share. */
  forgetStored(): void {
    for (const key of storedKeys()) {
      try {
        localStorage.removeItem(key);
      } catch {
        // The others are still removed.
      }
    }
  }
}

function storedSent(): SentEvent | null {
  try {
    return JSON.parse(sessionStorage.getItem(SENT_KEY) ?? 'null') as SentEvent | null;
  } catch {
    return null;
  }
}

function stored(eventId: string): string | null {
  try {
    return localStorage.getItem(KEY_PREFIX + eventId);
  } catch {
    return null;
  }
}

function storedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(KEY_PREFIX));
  } catch {
    return [];
  }
}
