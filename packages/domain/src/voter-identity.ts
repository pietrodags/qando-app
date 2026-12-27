/** `verified`: a name, and a confirmed email, which then votes once. */
export type VoterIdentity = 'anonymous' | 'named' | 'verified';

export function voterIdentityOf({
  anonymous,
  voterIdentity,
}: {
  readonly anonymous?: boolean | undefined;
  readonly voterIdentity?: VoterIdentity | undefined;
}): VoterIdentity {
  return voterIdentity ?? (anonymous ? 'anonymous' : 'named');
}
