import * as z from 'zod';

/** At least 128 random bits in base64url, without padding. */
const capabilityToken = /^[A-Za-z0-9_-]{22,64}$/;

/** Created by the page or by the API. */
export const managementTokenSchema = z.string().regex(capabilityToken);

/**
 * The capability to read and edit one vote. The voting page creates it before the first send, so a
 * repeated send carries the same token and a lost answer never costs the voter the link.
 */
export const voteTokenSchema = z.string().regex(capabilityToken);
