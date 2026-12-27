import { createHmac, hkdfSync } from 'node:crypto';

/**
 * What qando keeps of a voter's email: enough to know it again in its event, never to read it. The
 * event is in it, so that nothing tells that two votes of two events are of one person. A new
 * `secret` makes every event forget which emails have voted.
 *
 * The email comes trimmed and in lower case, as the contract reads it.
 */
export function voterFingerprints(secret: string): (eventId: string, email: string) => string {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'qando voters emails', 32));
  // In hexadecimal: the codes are stored under it, and Better Auth lowers its case (`auth.ts`).
  return (eventId, email) =>
    createHmac('sha256', key)
      .update(JSON.stringify([eventId, email]))
      .digest('hex');
}
