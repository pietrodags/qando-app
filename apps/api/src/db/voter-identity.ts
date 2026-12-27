import type { VoterIdentity } from '@qando/contracts';
import type { events } from './schema.js';

export function voterIdentityOf({
  anonymous,
  voterIdentity,
}: Pick<typeof events.$inferSelect, 'anonymous' | 'voterIdentity'>): VoterIdentity {
  return voterIdentity ?? (anonymous ? 'anonymous' : 'named');
}
