import { and, eq } from 'drizzle-orm';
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
 * For an event that asks for the email, once its organizer has another one: their vote goes with
 * them, and nothing that had confirmed the email they leave, which may be somebody else's by now,
 * reaches it. Of two votes, one of each email, the last one sent stays. `tx` holds the event.
 */
export async function moveOrganizersVote(
  tx: Queries,
  eventId: string,
  { from, to }: { readonly from: string; readonly to: string },
  fingerprintOf: FingerprintOf,
): Promise<void> {
  const [left, taken] = [fingerprintOf(eventId, from), fingerprintOf(eventId, to)];
  if (left === taken) return;
  const cast = await tx
    .select({
      id: participations.id,
      byOrganizer: participations.byOrganizer,
      emailFingerprint: participations.emailFingerprint,
      sentAt: participations.updatedAt,
    })
    .from(participations)
    .where(eq(participations.eventId, eventId));
  const own = organizersAmong(cast, left);
  if (own) {
    const another = cast.find((one) => one !== own && one.emailFingerprint === taken);
    const stays = another && another.sentAt > own.sentAt ? another : own;
    const goes = stays === own ? another : own;
    if (goes) await tx.delete(participations).where(eq(participations.id, goes.id));
    await tx
      .update(participations)
      .set({
        byOrganizer: true,
        emailFingerprint: taken,
        ...(stays === own && { editTokenHash: null }),
      })
      .where(eq(participations.id, stays.id));
  }
  await tx
    .delete(emailProofs)
    .where(and(eq(emailProofs.eventId, eventId), eq(emailProofs.emailFingerprint, left)));
}
