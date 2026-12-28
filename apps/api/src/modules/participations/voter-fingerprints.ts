import { createHmac, hkdfSync } from 'node:crypto';

/**
 * What qando keeps of a voter's email: enough to know it again in its event, never to read it. The
 * event is in it, so that nothing tells that two votes of two events are of one person. The ways of
 * writing one mailbox ("eva+cena@…") share it, so none of them votes again. A new `secret` makes
 * every event forget which emails have voted.
 *
 * The email comes trimmed and in lower case, as the contract reads it.
 */
export function voterFingerprints(secret: string): (eventId: string, email: string) => string {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'qando voters emails', 32));
  // In hexadecimal: the codes are stored under it, and Better Auth lowers its case (`auth.ts`).
  return (eventId, email) =>
    createHmac('sha256', key)
      .update(JSON.stringify([eventId, mailboxOf(email)]))
      .digest('hex');
}

const gmailDomains = ['gmail.com', 'googlemail.com'];

function mailboxOf(email: string): string {
  const at = email.lastIndexOf('@');
  const domain = email.slice(at + 1);
  const name = email.slice(0, at).replace(/(?<=.)\+.*/, '');
  // Only Gmail keeps the dotted names for their owner: elsewhere, a company's Google accounts
  // included, "eva.ruiz" and "evaruiz" may be two people, and one would open the other's vote.
  return gmailDomains.includes(domain)
    ? `${name.replaceAll('.', '')}@gmail.com`
    : `${name}@${domain}`;
}
