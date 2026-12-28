import { lastSignOut } from '../../core/auth/last-sign-out';

export type Choice = 'quick' | 'days';

export interface KeptCode {
  readonly name: string;
  readonly email: string;
  readonly token: string;
  readonly choice: Choice;
  /** When another code may be asked, in milliseconds since the epoch. */
  readonly resendAt: number;
}

interface Kept {
  readonly eventId: string;
  readonly lastSignOut: string | null;
  readonly code: KeptCode;
}

const KEY = 'qando.voterCodeAsked';

/**
 * The code this tab waits for in the event: a phone may load the page again while the voter reads
 * the email in another app. Null once somebody has signed out of this browser.
 */
export function keptCode(eventId: string): KeptCode | null {
  const kept = readKept();
  return kept?.eventId === eventId && kept.lastSignOut === lastSignOut() ? kept.code : null;
}

export function keepCode(eventId: string, code: KeptCode): void {
  try {
    const kept: Kept = { eventId, lastSignOut: lastSignOut(), code };
    sessionStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Nothing kept: the page still asks for the code until it is loaded again.
  }
}

export function forgetCode(eventId: string): void {
  if (readKept()?.eventId === eventId) sessionStorage.removeItem(KEY);
}

function readKept(): Kept | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
  } catch {
    return null;
  }
}
