import * as z from 'zod';

/** At least 128 bits that nobody can guess, in base64url without padding. */
const capabilityToken = /^[A-Za-z0-9_-]{22,64}$/;

export const managementTokenSchema = z.string().regex(capabilityToken);

/**
 * The capability to read and edit one vote. The voting page creates it before the first send, so a
 * repeated send carries the same token and a lost answer never costs the voter the link. The one of
 * a person on an event's list of who votes comes from the API, in a link of their own, and casts
 * their vote too.
 */
export const voteTokenSchema = z.string().regex(capabilityToken);
