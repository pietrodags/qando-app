import { Service } from '@angular/core';

const KEY_PREFIX = 'qando.managementToken.';

/**
 * One token per event whose management link this browser opened. A browser that refuses its storage
 * (private windows, blocked site data) keeps them for the page alone. Signing out forgets them all,
 * so a shared computer keeps no way into anyone's events; the links stay in their emails.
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

  forgetAll(): void {
    this.unstored.clear();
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
