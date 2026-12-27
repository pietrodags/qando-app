import { newCapabilityToken } from '../api/capability-token';

const KEY = 'qando.lastSignOut';

/**
 * Another one as each sign-out of this browser is asked, in whatever tab, and again once done; null
 * before the first: what a tab keeps of a person is not to be shown once this has changed, also
 * when that tab was closed or on another site meanwhile, where `Session` hears nothing.
 */
export function lastSignOut(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function rememberSignOut(): void {
  try {
    localStorage.setItem(KEY, newCapabilityToken());
  } catch {
    // A browser that refuses its storage keeps nothing of anybody either.
  }
}
