import { Service } from '@angular/core';
import { newCapabilityToken } from '../api/capability-token';
import { markedSignedIn } from './signed-in-mark';

const KEY_PREFIX = 'qando.managementToken.';

interface SentEvent {
  readonly token: string;
  readonly idempotencyKey: string;
  readonly account: string;
}

/**
 * One token per event created in this browser or opened from a management link that carries one. A
 * browser that refuses its storage (blocked site data) keeps them for the page alone. Signing out
 * forgets them all, so a shared computer keeps no way into anyone's events.
 */
@Service()
export class ManagementTokens {
  private readonly unstored = new Map<string, string>();
  private sent: SentEvent | null = null;
  private readonly awaited = new Set<string>();

  constructor() {
    try {
      // A tab open since an earlier version of qando may hold a token here.
      sessionStorage.removeItem('qando.sentEvent');
    } catch {
      // A storage that refuses to be used kept nothing.
    }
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
   * The token to create an event with, for the account of that email: the same one while the event
   * of the same idempotency key is sent again, as an answer lost on the way may be of an event
   * created. On this page alone until `keepSent`: a reload or the end of the session loses it.
   */
  toSend(idempotencyKey: string, account: string): string {
    if (this.sent?.idempotencyKey !== idempotencyKey || this.sent.account !== account) {
      this.sent = { token: newCapabilityToken(), idempotencyKey, account };
    }
    const { token } = this.sent;
    this.awaited.add(token);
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
  }

  of(eventId: string): string | null {
    return this.unstored.get(eventId) ?? stored(eventId);
  }

  forgetInThisTab(): void {
    this.unstored.clear();
    this.awaited.clear();
    this.forgetSent();
  }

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
