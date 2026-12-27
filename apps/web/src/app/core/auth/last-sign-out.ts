import { newCapabilityToken } from '../api/capability-token';
import { currentSignIn } from './signed-in-mark';

const KEY = 'qando.lastSignOut';
const ASKED_KEY = 'qando.signOutAsked';

/**
 * Another one after each sign-out of this browser, whatever tab it was done in, and null before the
 * first: what a tab keeps of a person is not to be shown once this has changed, also when that tab
 * was closed or on another site meanwhile, where `Session` hears nothing.
 */
export function lastSignOut(): string | null {
  return read(KEY);
}

export function rememberSignOut(): void {
  write(KEY, newCapabilityToken());
  setSignOutAsked(false);
}

/**
 * Whether the person asked to end the session of this sign-in, in any tab, and it is not known
 * what became of it: the answer may have been lost, and the session be found ended later.
 */
export function signOutAsked(): boolean {
  const asked = read(ASKED_KEY);
  // The mark may have gone with the session.
  return asked !== null && (currentSignIn() ?? asked) === asked;
}

export function setSignOutAsked(asked: boolean): void {
  write(ASKED_KEY, asked ? (currentSignIn() ?? '') : null);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // A browser that refuses its storage keeps nothing of anybody either.
  }
}
