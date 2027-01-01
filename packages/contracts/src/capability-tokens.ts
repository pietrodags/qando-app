import * as z from 'zod';

const capabilityToken = /^[A-Za-z0-9_-]{22,64}$/;

/** At least 128 random bits in base64url, created by the page or by the API. */
export const managementTokenSchema = z.string().regex(capabilityToken);

/**
 * The capability to read and edit one vote. The voting page creates it (at least 128 random
 * bits, base64url without padding) before the first send, so a repeated send carries the same
 * token and a lost answer never costs the voter the link.
 */
export const voteTokenSchema = z.string().regex(capabilityToken);
