import { and, eq } from 'drizzle-orm';
import { emailProofs, participations } from '../../db/schema.js';
import type { Queries } from '../auth/whole-requests.js';

export type FingerprintOf = (eventId: string, email: string) => string;

interface Cast {
  readonly byOrganizer: boolean;
  readonly emailFingerprint: string | null;
}

/** The email finds the vote cast with it through the participation link, which has no mark. */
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
 * reaches it. `tx` holds the event.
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
    })
    .from(participations)
    .where(eq(participations.eventId, eventId));
  const own = organizersAmong(cast, left);
  if (own) {
    const another = cast.some((one) => one !== own && one.emailFingerprint === taken);
    await tx
      .update(participations)
      .set({ byOrganizer: true, editTokenHash: null, emailFingerprint: another ? null : taken })
      .where(eq(participations.id, own.id));
  }
  await tx
    .delete(emailProofs)
    .where(and(eq(emailProofs.eventId, eventId), eq(emailProofs.emailFingerprint, left)));
}
