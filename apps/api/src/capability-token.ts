import { createHash, randomBytes } from 'node:crypto';

/**
 * What is stored of a capability token (a vote's edit link, an event's management link), never
 * the token itself. Tokens carry at least 128 random bits, so a fast hash without salt is enough.
 */
export function hashCapabilityToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newCapabilityToken(): string {
  return randomBytes(16).toString('base64url');
}
