import { sameVoterName } from '@qando/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { hashCapabilityToken } from '../capability-token.js';
import type { Database } from '../db/database.js';
import { cancelledEvents, emailProofs, events, eventVoters, participations } from '../db/schema.js';
import type { Queries } from '../modules/auth/whole-requests.js';
import { organizersAmong } from '../modules/participations/organizers-vote-repository.js';
import { type FingerprintOf, mailboxOf } from '../modules/participations/voter-fingerprints.js';
import type { VoterTokens } from '../modules/participations/voter-tokens.js';
import { personOnSavedList } from '../modules/voter-lists/voter-lists-repository.js';

/**
 * qando keeps no participant's email, so a request names the vote by what the participant holds:
 * their edit link (the event's ID and the token), or the event's link and their name or, in an
 * event that asks for it, their email, whose fingerprint is all that is stored. The email of the
 * organizer's account names the organizer's own vote in any event: it may have no edit link.
 */
export type VoterRequest = { readonly publicId: string } & (
  { readonly token: string } | { readonly name: string } | { readonly email: string }
);

export interface IdentifiedVote {
  /** Null on an anonymous event. */
  readonly name: string | null;
  readonly castAt: Date;
}

export type ParticipantDeletion =
  | { readonly outcome: 'no event' }
  | {
      readonly outcome:
        | 'cancelled'
        | 'anonymous'
        | 'asks for email'
        | 'no email'
        | 'organizer without vote'
        | 'only its organizer'
        | 'no vote';
      readonly title: string;
      /** Votes or names were deleted there on request since then: theirs may be one of them. */
      readonly deletionsSince?: Date;
    }
  | {
      readonly outcome: 'several';
      readonly title: string;
      readonly count: number;
      readonly deletionsSince?: Date;
    }
  | {
      readonly outcome: 'found' | 'deleted';
      readonly title: string;
      /**
       * Null for an email confirmed in the event, or a person on its list, that has not voted, and
       * for somebody on the saved list alone.
       */
      readonly vote: IdentifiedVote | null;
      /** Their name on the event's list of who votes, which goes too. */
      readonly listed?: string;
      /** The same on the saved list that the event's people came from. */
      readonly saved?: string;
      /** The organizer has voted under the name too, and their vote stays. */
      readonly organizerToo?: true;
      /**
       * Only if this may not be what is asked for now: another person's, a vote that whoever asked
       * for another one keeps, or the confirmation of an email whose vote is one of those deleted.
       */
      readonly deletionsSince?: Date;
    };

/**
 * Deletes the vote, every confirmation with its email's fingerprint and its voter's name on the
 * event's list and on the saved one it came from only when `confirmed`; without it, it answers what
 * it would delete (`found`). A name identifies nobody where the event asks for the email: its voter
 * can ask from theirs, and the name may be another's. Elsewhere it identifies a voter only when no
 * other of the event, on its list or not, has that name, and never the vote known as the
 * organizer's (`organizersAmong`), which the email of their account finds: whoever asks may be
 * another person of that name, taken out of the event.
 */
export function deleteParticipant(
  db: Database,
  fingerprintOf: FingerprintOf,
  tokens: VoterTokens,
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
        voterListId: events.voterListId,
        organizerEmail: events.organizerEmail,
        deletionsSince: events.deletionsOnRequestSince,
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
    const { title, deletionsSince } = event;
    const ofTheEvent = { title, ...(deletionsSince && { deletionsSince }) };
    const asksForEmail = event.voterIdentity === 'verified';
    if ('name' in request && event.voterIdentity !== 'named') {
      return { outcome: asksForEmail ? 'asks for email' : 'anonymous', ...ofTheEvent };
    }
    const fromOrganizer =
      'email' in request && mailboxOf(request.email) === mailboxOf(event.organizerEmail);
    if ('email' in request && !asksForEmail && !fromOrganizer) {
      return { outcome: 'no email', ...ofTheEvent };
    }
    const requested =
      'email' in request
        ? fingerprintOf(event.id, request.email)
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
        voterId: participations.voterId,
        castAt: participations.createdAt,
      })
      .from(participations)
      .where(eq(participations.eventId, event.id));
    const people = await tx
      .select({ id: eventVoters.id, name: eventVoters.name })
      .from(eventVoters)
      .where(eq(eventVoters.eventId, event.id));
    const voters: { person?: (typeof people)[number]; cast?: (typeof votes)[number] }[] = [
      ...people.map((person) => {
        const cast = votes.find(({ voterId }) => voterId === person.id);
        return { person, ...(cast && { cast }) };
      }),
      ...votes.filter(({ voterId }) => voterId === null).map((cast) => ({ cast })),
    ];
    const organizers = organizersAmong(votes, fingerprintOf(event.id, event.organizerEmail));
    const holder = 'token' in request ? tokens.holderAmong(people, request.token) : undefined;
    const named = ({ person, cast }: (typeof voters)[number]) => {
      if (holder) return person === holder;
      if (requested !== undefined && cast?.emailFingerprint === requested) return true;
      if ('token' in request) return cast?.tokenHash === hashCapabilityToken(request.token);
      const name = person?.name ?? cast?.name ?? null;
      return 'name' in request && name !== null && sameVoterName(name, request.name);
    };
    const matches: typeof voters =
      fromOrganizer && organizers ? [{ cast: organizers }] : voters.filter(named);
    if (matches.length > 1) return { outcome: 'several', ...ofTheEvent, count: matches.length };
    const [match = {}] = matches;
    const organizerNamed =
      'name' in request && organizers !== undefined && match.cast === organizers;
    const { person, cast }: typeof match = organizerNamed ? {} : match;
    const savedAs = 'name' in request ? request.name : person?.name;
    const saved =
      event.voterListId !== null && savedAs !== undefined
        ? await personOnSavedList(tx, event.voterListId, savedAs)
        : undefined;
    if (organizerNamed && !saved) return { outcome: 'only its organizer', ...ofTheEvent };
    // One email has two once the secret is changed: its vote keeps the one it was cast with.
    const fingerprints = [cast?.emailFingerprint, requested].filter((one) => one != null);
    const proofs = and(
      eq(emailProofs.eventId, event.id),
      inArray(emailProofs.emailFingerprint, fingerprints),
    );
    const nobody = !person && !cast && !saved;
    if (nobody && (await tx.$count(emailProofs, proofs)) === 0) {
      const withoutVote = fromOrganizer && !asksForEmail;
      return { outcome: withoutVote ? 'organizer without vote' : 'no vote', ...ofTheEvent };
    }

    // A name finds the one left of two voters; the link of a vote deleted, the next one sent from
    // its browser, whoever sends it; and an email, given or confirmed by the link, the vote its
    // person may be keeping, or none once theirs was deleted. A person's own link is nobody
    // else's, ever.
    const unsure =
      deletionsSince !== null &&
      (nobody ||
        'name' in request ||
        (cast && !holder && (requested !== undefined || cast.castAt >= deletionsSince)));
    const identified = {
      title,
      vote: cast ? { name: cast.name, castAt: cast.castAt } : null,
      ...(person && { listed: person.name }),
      ...(saved && { saved: saved.name }),
      ...(organizerNamed && ({ organizerToo: true } as const)),
      ...(unsure && { deletionsSince }),
    };
    if (!confirmed) return { outcome: 'found', ...identified };
    // Its answers go with it (their key cascades), and its voter only after it: the key of the vote
    // keeps whoever has one.
    if (cast) await tx.delete(participations).where(eq(participations.id, cast.id));
    if (person) await tx.delete(eventVoters).where(eq(eventVoters.id, person.id));
    await saved?.takeOff();
    await tx.delete(emailProofs).where(proofs);
    if (!deletionsSince && (cast || person || saved)) {
      await tx
        .update(events)
        .set({ deletionsOnRequestSince: sql`now()` })
        .where(eq(events.id, event.id));
    }
    return { outcome: 'deleted', ...identified };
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
