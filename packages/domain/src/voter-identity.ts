/** `verified`: a name, and a confirmed email, which then votes once. */
export type VoterIdentity = 'anonymous' | 'named' | 'verified';

/** What an event asks of its voters, also where it is told with `anonymous` alone. */
export function voterIdentityOf({
  anonymous,
  voterIdentity,
}: {
  readonly anonymous?: boolean | undefined;
  readonly voterIdentity?: VoterIdentity | undefined;
}): VoterIdentity {
  return voterIdentity ?? (anonymous ? 'anonymous' : 'named');
}
