import { createHmac, hkdfSync } from 'node:crypto';

export type FingerprintOf = (eventId: string, email: string) => string;

/**
 * What qando keeps of a voter's email: enough to know it again in its event, never to read it. The
 * event is in it, so that nothing tells that two votes of two events are of one person. The emails
 * of one `mailboxOf` share it. A new `secret` makes every event forget which emails have voted.
 *
 * The email comes trimmed and in lower case, as the contract reads it.
 */
export function voterFingerprints(secret: string): FingerprintOf {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'qando voters emails', 32));
  // In hexadecimal: the codes are stored under it, and Better Auth lowers its case (`auth.ts`).
  return (eventId, email) =>
    createHmac('sha256', key)
      .update(JSON.stringify([eventId, mailboxOf(email)]))
      .digest('hex');
}

/**
 * What a provider leaves out of a name, and gives to nobody else. Not in any other domain, a
 * company's Google accounts included: "eva.ruiz" and "evaruiz" may be two people there, and one
 * would open the other's vote.
 */
const leftOutIn: Readonly<Record<string, RegExp>> = {
  'gmail.com': /\./g,
  'proton.me': /[._-]/g,
  'protonmail.com': /[._-]/g,
  'protonmail.ch': /[._-]/g,
  'pm.me': /[._-]/g,
};

/**
 * One way of writing the emails taken as one voter's ("eva+cena@…" and "eva@…"), for what goes by
 * voter. Never to send to: it may not be the address the voter gave.
 */
export function mailboxOf(email: string): string {
  const at = email.lastIndexOf('@');
  const written = email.slice(at + 1);
  const domain = written === 'googlemail.com' ? 'gmail.com' : written;
  const name = email.slice(0, at).replace(/(?<=.)\+.*/, '');
  const leftOut = leftOutIn[domain];
  return `${leftOut ? name.replace(leftOut, '') : name}@${domain}`;
}
