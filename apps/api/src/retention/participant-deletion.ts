import { sameVoterName } from '@qando/domain';
import { and, eq } from 'drizzle-orm';
import { hashCapabilityToken } from '../capability-token.js';
import type { Database } from '../db/database.js';
import { cancelledEvents, emailProofs, events, participations } from '../db/schema.js';
import type { Queries } from '../modules/auth/whole-requests.js';
import { organizersAmong } from '../modules/participations/organizers-vote-repository.js';
import { type FingerprintOf, mailboxOf } from '../modules/participations/voter-fingerprints.js';

/**
 * qando keeps no participant's email, so a request names the vote by what the participant holds:
 * their edit link (the event's ID and the token), or the event's link and their name, or their
 * email in an event that asks for it, whose fingerprint is all that is stored. The email of the
 * organizer's account names the organizer's own vote in any event: it may have no edit link.
 */
export type VoterRequest =
  | { readonly publicId: string; readonly token: string }
  | { readonly publicId: string; readonly name: string }
  | {
      readonly publicId: string;
      readonly email: string;
      readonly fingerprintOf: FingerprintOf;
    };

export interface IdentifiedVote {
  /** Null on an anonymous event. */
  readonly name: string | null;
  readonly castAt: Date;
}

export type ParticipantDeletion =
  | { readonly outcome: 'no event' }
  | {
      readonly outcome:
        'cancelled' | 'anonymous' | 'no email' | 'organizer without vote' | 'no vote';
      readonly title: string;
    }
  | { readonly outcome: 'several'; readonly title: string; readonly count: number }
  | {
      readonly outcome: 'found' | 'deleted';
      readonly title: string;
      /** Null for an email that is confirmed in the event and has not voted. */
      readonly vote: IdentifiedVote | null;
    };

/**
 * Deletes the vote, and every confirmation of its email, only when `confirmed`; without it, it
 * answers what it would delete (`found`). A name identifies a vote only when it is the event's one
 * vote with that name.
 */
export function deleteParticipant(
  db: Database,
  request: VoterRequest,
  confirmed: boolean,
): Promise<ParticipantDeletion> {
  return db.transaction(async (tx) => {
    // FOR UPDATE: a vote being cast or changed holds the event FOR SHARE, so the votes are read
    // once it is stored, and none is cast or renamed until this one is deleted: a second vote of
    // the name, or a new name, is always seen before deleting.
    const [event] = await tx
      .select({
        id: events.id,
        title: events.title,
        voterIdentity: events.voterIdentity,
        organizerEmail: events.organizerEmail,
      })
      .from(events)
      .where(eq(events.publicId, request.publicId))
      .for('update');
    if (!event) {
      const [cancelled] = await tx
        .select({ title: cancelledEvents.title })
        .from(cancelledEvents)
        .where(eq(cancelledEvents.publicId, request.publicId));
      return cancelled ? { outcome: 'cancelled', title: cancelled.title } : { outcome: 'no event' };
    }
    const { title } = event;
    if ('name' in request && event.voterIdentity === 'anonymous') {
      return { outcome: 'anonymous', title };
    }
    const asksForEmail = event.voterIdentity === 'verified';
    const fromOrganizer =
      'email' in request && mailboxOf(request.email) === mailboxOf(event.organizerEmail);
    if ('email' in request && !asksForEmail && !fromOrganizer) {
      return { outcome: 'no email', title };
    }
    const requested =
      'email' in request
        ? request.fingerprintOf(event.id, request.email)
        : 'token' in request
          ? await emailConfirmedBy(tx, event.id, request.token)
          : undefined;

    const votes = await tx
      .select({
        id: participations.id,
        name: participations.name,
        tokenHash: participations.editTokenHash,
        byOrganizer: participations.byOrganizer,
        emailFingerprint: participations.emailFingerprint,
        castAt: participations.createdAt,
      })
      .from(participations)
      .where(eq(participations.eventId, event.id));
    const own = fromOrganizer && requested ? organizersAmong(votes, requested) : undefined;
    const named = (cast: (typeof votes)[number]) => {
      if (requested !== undefined && cast.emailFingerprint === requested) return true;
      if ('token' in request) return cast.tokenHash === hashCapabilityToken(request.token);
      return 'name' in request && cast.name !== null && sameVoterName(cast.name, request.name);
    };
    const matches = own ? [own] : votes.filter(named);
    const [match] = matches;
    const fingerprint = match ? match.emailFingerprint : requested;
    const proofs =
      fingerprint != null &&
      and(eq(emailProofs.eventId, event.id), eq(emailProofs.emailFingerprint, fingerprint));
    if (!match && !(proofs && (await tx.$count(emailProofs, proofs)) > 0)) {
      const withoutVote = fromOrganizer && !asksForEmail;
      return { outcome: withoutVote ? 'organizer without vote' : 'no vote', title };
    }
    if (matches.length > 1) return { outcome: 'several', title, count: matches.length };

    const vote = match ? { name: match.name, castAt: match.castAt } : null;
    if (!confirmed) return { outcome: 'found', title, vote };
    // Its answers go with it (their key cascades).
    if (match) await tx.delete(participations).where(eq(participations.id, match.id));
    if (proofs) await tx.delete(emailProofs).where(proofs);
    return { outcome: 'deleted', title, vote };
  });
}

async function emailConfirmedBy(
  queries: Queries,
  eventId: string,
  token: string,
): Promise<string | undefined> {
  const [proof] = await queries
    .select({ emailFingerprint: emailProofs.emailFingerprint })
    .from(emailProofs)
    .where(
      and(eq(emailProofs.eventId, eventId), eq(emailProofs.tokenHash, hashCapabilityToken(token))),
    );
  return proof?.emailFingerprint;
}
