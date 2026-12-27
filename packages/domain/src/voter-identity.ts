/** `verified`: a name, and an email confirmed with a code, which then votes once. */
export type VoterIdentity = 'anonymous' | 'named' | 'verified';

/** What an event asks of its voters, also where it was told or stored with `anonymous` alone. */
export function voterIdentityOf({
  anonymous,
  voterIdentity,
}: {
  readonly anonymous: boolean;
  readonly voterIdentity?: VoterIdentity | null | undefined;
}): VoterIdentity {
  return voterIdentity ?? (anonymous ? 'anonymous' : 'named');
}
