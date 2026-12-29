import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { emailProofs, participations } from '../../db/schema.js';
import type { Queries } from '../auth/whole-requests.js';

export type FingerprintOf = (eventId: string, email: string) => string;

interface Cast {
  readonly byOrganizer: boolean;
  readonly emailFingerprint: string | null;
}

export function organizersAmong<T extends Cast>(
  cast: readonly T[],
  fingerprint: string,
): T | undefined {
  return (
    cast.find(({ byOrganizer }) => byOrganizer) ??
    cast.find(({ emailFingerprint }) => emailFingerprint === fingerprint)
  );
}

/**
 * For an event that asks for the email, once its organizer's is `to` and no longer `from`: of the
 * votes they cast with the two, the last one sent stays, as theirs, and nothing that had confirmed
 * the email they leave, which may be somebody else's by now, reaches it. `tx` holds the event.
 */
export async function moveOrganizersVote(
  tx: Queries,
  eventId: string,
  { from, to }: { readonly from: string; readonly to: string },
  fingerprintOf: FingerprintOf,
): Promise<void> {
  const [left, taken] = [fingerprintOf(eventId, from), fingerprintOf(eventId, to)];
  // Two ways of writing one mailbox: what had confirmed it still may reach the vote.
  if (left === taken) return;
  const [stays, ...others] = await tx
    .select({ id: participations.id, emailFingerprint: participations.emailFingerprint })
    .from(participations)
    .where(
      and(
        eq(participations.eventId, eventId),
        or(participations.byOrganizer, inArray(participations.emailFingerprint, [left, taken])),
      ),
    )
    .orderBy(desc(participations.updatedAt));
  if (stays) {
    for (const { id } of others) await tx.delete(participations).where(eq(participations.id, id));
    await tx
      .update(participations)
      .set({
        byOrganizer: true,
        emailFingerprint: taken,
        ...(stays.emailFingerprint !== taken && { editTokenHash: null }),
      })
      .where(eq(participations.id, stays.id));
  }
  await tx
    .delete(emailProofs)
    .where(and(eq(emailProofs.eventId, eventId), eq(emailProofs.emailFingerprint, left)));
}
