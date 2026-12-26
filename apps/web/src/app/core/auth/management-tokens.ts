import { Service } from '@angular/core';
import { newCapabilityToken } from '../api/capability-token';

const KEY_PREFIX = 'qando.managementToken.';

const SENT_KEY = 'qando.sentEvent';

interface SentEvent {
  readonly token: string;
  readonly event: string;
}

/**
 * One token per event created in this browser or opened from a management link that carries one. A
 * browser that refuses its storage (blocked site data) keeps them for the page alone. Signing out
 * forgets them all, so a shared computer keeps no way into anyone's events.
 */
@Service()
export class ManagementTokens {
  private readonly unstored = new Map<string, string>();
  /** The event last sent to be created, kept over a reload of this tab. */
  private sent = storedSent();
  /** The tokens events were sent with from this tab, each with its event's ID once answered. */
  private readonly own = new Map<string, string | null>();

  keep(eventId: string, token: string): void {
    try {
      localStorage.setItem(KEY_PREFIX + eventId, token);
      this.unstored.delete(eventId);
    } catch {
      this.unstored.set(eventId, token);
    }
  }

  /**
   * The token to create `event` with: the same one while the same event is sent again, as an answer
   * lost on the way may be of an event created.
   */
  toSend(event: string): string {
    if (this.sent?.event !== event) this.sent = { token: newCapabilityToken(), event };
    const { token } = this.sent;
    this.own.set(token, this.own.get(token) ?? null);
    try {
      sessionStorage.setItem(SENT_KEY, JSON.stringify(this.sent));
    } catch {
      // Sent again after a reload, it is another event.
    }
    return token;
  }

  /** For the answer to an event sent: keeps nothing when its token was forgotten meanwhile. */
  keepSent(eventId: string, token: string): void {
    if (!this.own.has(token)) return;
    this.own.set(token, eventId);
    this.keep(eventId, token);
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
   * Forgets what other tabs cannot: the tokens the page keeps alone, and those of the events sent
   * from this tab, whose answer may have come once another tab had forgotten every token.
   */
  forgetOwn(): void {
    this.unstored.clear();
    this.forgetSent();
    for (const eventId of this.own.values()) {
      if (eventId !== null) removeStored(KEY_PREFIX + eventId);
    }
    this.own.clear();
  }

  forgetAll(): void {
    storedKeys().forEach(removeStored);
    this.forgetOwn();
  }
}

function removeStored(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // The others are still removed.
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
