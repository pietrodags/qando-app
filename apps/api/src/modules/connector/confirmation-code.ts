import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { factsWritten, type DecisionFacts } from '@qando/domain';

export interface Confirming {
  readonly action: 'confirm';
  readonly accountId: string;
  readonly applicationId: string;
  readonly eventId: string;
  readonly optionId: string;
  readonly facts: DecisionFacts;
}

export interface Cancelling {
  readonly action: 'cancel';
  readonly accountId: string;
  readonly applicationId: string;
  readonly eventId: string;
}

export type Asked = Confirming | Cancelling;

export interface ConfirmationCodes {
  give(asked: Asked, at: Date): string;
  /**
   * Whether `code` was given for exactly that within `lifetime` before `at`: whatever its case,
   * with or without its hyphen, and with spaces around it.
   */
  holds(code: string, asked: Asked, at: Date): boolean;
}

/** In seconds. */
const lifetime = 600;

/**
 * Crockford's letters and digits: without I, L and O, which are taken for 1 and 0, and U, which
 * Crockford leaves out against accidental obscenities.
 */
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Bytes of the signature: 40 bits, 8 letters of 5 bits. */
const kept = 5;

/**
 * No assistant can be counted on to ask the organizer first: a code makes the second call wait for
 * a first one, the one whose answer the organizer is shown. It is not a secret from the assistant,
 * which reads it. Codes are stored nowhere: a code is the signature of what it was given for and
 * the second it was given in, so a second call holds it against the event as it is then. One nobody
 * gave, or given for anything else, holds by chance about once in 1.8 billion tries, as it is
 * checked against a 40-bit signature for each second of `lifetime`.
 */
export function confirmationCodes(secret: string): ConfirmationCodes {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'qando confirmation codes', 32));
  const signature = (asked: Asked, second: number) =>
    createHmac('sha256', key).update(signed(asked, second)).digest().subarray(0, kept);
  const secondOf = (at: Date) => Math.floor(at.getTime() / 1000);
  return {
    give: (asked, at) => written(signature(asked, secondOf(at))),
    holds: (code, asked, at) => {
      const given = read(code);
      if (given === undefined) return false;
      const now = secondOf(at);
      for (let second = now; second > now - lifetime; second -= 1) {
        if (timingSafeEqual(given, signature(asked, second))) return true;
      }
      return false;
    },
  };
}

/** Every part apart from the others, so none can pass for another. */
function signed(asked: Asked, second: number): string {
  const { action, accountId, applicationId, eventId } = asked;
  const parts: (number | string)[] = [second, action, accountId, applicationId, eventId];
  if (asked.action === 'confirm') parts.push(asked.optionId, factsWritten(asked.facts));
  return JSON.stringify(parts);
}

function written(bytes: Buffer): string {
  let bits = 0n;
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
  let letters = '';
  for (let shift = 35n; shift >= 0n; shift -= 5n)
    letters += alphabet.charAt(Number((bits >> shift) & 31n));
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

function read(code: string): Buffer | undefined {
  const letters = code.trim().toUpperCase().replace('-', '');
  if (!/^[0-9A-HJKMNP-TV-Z]{8}$/.test(letters)) return undefined;
  let bits = 0n;
  for (const letter of letters) bits = (bits << 5n) | BigInt(alphabet.indexOf(letter));
  const bytes = Buffer.alloc(kept);
  for (let index = kept - 1; index >= 0; index -= 1) {
    bytes[index] = Number(bits & 255n);
    bits >>= 8n;
  }
  return bytes;
}
