export interface VotingLink {
  readonly path: string;
  readonly url: string;
}

export function votingLink(participationId: string): VotingLink {
  const path = `/vote/${participationId}`;
  return { path, url: `${location.origin}${path}` };
}
