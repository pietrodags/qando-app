import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * The token of each person on an event's list, which goes in the link of their own. It is worked
 * out from their ID and stored nowhere, not even its hash: the link is the same one whenever it is
 * shown again, and a copy of the database gives nobody's. A new `secret` voids every link sent.
 */
export interface VoterTokens {
  of(voterId: string): string;
  holderAmong<T extends { readonly id: string }>(
    people: readonly T[],
    token: string,
  ): T | undefined;
}

export function voterTokens(secret: string): VoterTokens {
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'qando voters links', 32));
  const tokenOf = (voterId: string) =>
    createHmac('sha256', key).update(voterId).digest().subarray(0, 16).toString('base64url');
  return {
    of: tokenOf,
    holderAmong: (people, token) => {
      const sent = Buffer.from(token);
      return people.find(({ id }) => {
        const own = Buffer.from(tokenOf(id));
        return own.length === sent.length && timingSafeEqual(own, sent);
      });
    },
  };
}
