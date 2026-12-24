import { Service } from '@angular/core';

const KEY_PREFIX = 'qando.managementToken.';

/**
 * One token per event created in this browser or opened from a management link that carries one. A
 * browser that refuses its storage (blocked site data) keeps them for the page alone. Signing out
 * forgets them all, so a shared computer keeps no way into anyone's events.
 */
@Service()
export class ManagementTokens {
  private readonly unstored = new Map<string, string>();

  keep(eventId: string, token: string): void {
    try {
      localStorage.setItem(KEY_PREFIX + eventId, token);
      this.unstored.delete(eventId);
    } catch {
      this.unstored.set(eventId, token);
    }
  }

  of(eventId: string): string | null {
    return this.unstored.get(eventId) ?? stored(eventId);
  }

  /** Only the ones this page alone keeps, in a browser that refuses its storage. */
  forgetUnstored(): void {
    this.unstored.clear();
  }

  forgetAll(): void {
    this.forgetUnstored();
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
