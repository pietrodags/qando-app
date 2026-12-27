import { Service, signal } from '@angular/core';
import { managementTokenSchema } from '@qando/contracts';
import { newCapabilityToken } from '../api/capability-token';
import { currentSignIn } from './signed-in-mark';

const KEY_PREFIX = 'qando.managementToken.';

interface SentEvent {
  readonly token: string;
  readonly idempotencyKey: string;
  readonly signIn: string | null;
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
  /** By the token of each event sent, the sign-in it was sent from. */
  private readonly awaited = new Map<string, string | null>();
  private readonly claimCount = signal(0);
  /**
   * How many management links this page has taken: a page that shows an event reads it again
   * when it grows, as when the full link is pasted over the refused page of its event.
   */
  readonly claims = this.claimCount.asReadonly();

  constructor() {
    try {
      // A tab open since an earlier version of qando may hold a token here.
      sessionStorage.removeItem('qando.sentEvent');
    } catch {
      // A storage that refuses to be used kept nothing.
    }
  }

  /** Takes the token of a management link; a malformed one (a link cut short) is ignored. */
  claim(eventId: string, token: string): void {
    if (!managementTokenSchema.safeParse(token).success) return;
    this.keep(eventId, token);
    this.claimCount.update((count) => count + 1);
  }

  /**
   * The token to create an event with: the same one while the event of the same idempotency key is
   * sent again from the same sign-in, as an answer lost on the way may be of an event created. On
   * this page alone until `keepSent`: a reload or the end of the session loses it.
   */
  toSend(idempotencyKey: string): string {
    const signIn = currentSignIn();
    if (this.sent?.idempotencyKey !== idempotencyKey || this.sent.signIn !== signIn) {
      this.sent = { token: newCapabilityToken(), idempotencyKey, signIn };
    }
    const { token } = this.sent;
    this.awaited.set(token, signIn);
    return token;
  }

  /**
   * For the answer to an event sent: keeps nothing when the session it was sent in has ended,
   * whoever has signed in since.
   */
  keepSent(eventId: string, token: string): void {
    const signIn = currentSignIn();
    if (signIn !== null && this.awaited.get(token) === signIn) this.keep(eventId, token);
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

  private keep(eventId: string, token: string): void {
    try {
      localStorage.setItem(KEY_PREFIX + eventId, token);
      this.unstored.delete(eventId);
    } catch {
      this.unstored.set(eventId, token);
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
