import { sameVoterName } from '@qando/domain';
import { and, eq } from 'drizzle-orm';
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
 * their edit link (the event's ID and the token), or the event's link and their name, or their
 * email in an event that asks for it, whose fingerprint is all that is stored. The email of the
 * organizer's account names the organizer's own vote in any event: it may have no edit link.
 */
export type VoterRequest =
  | {
      readonly publicId: string;
      readonly token: string;
      readonly voterTokens: VoterTokens;
    }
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
      readonly outcome: 'cancelled' | 'anonymous' | 'no email' | 'organizer without vote';
      readonly title: string;
    }
  | {
      readonly outcome: 'no vote';
      readonly title: string;
      /** The link of whoever has left the list finds nobody; the saved one may keep their name. */
      readonly hasVoterList?: true;
    }
  | { readonly outcome: 'several'; readonly title: string; readonly count: number }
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
    };

/**
 * Deletes the vote, every confirmation of its email and its voter's name on the event's list and on
 * the saved one it came from only when `confirmed`; without it, it answers what it would delete
 * (`found`). A name identifies somebody only when nobody else has it in the event, on its list or
 * on the saved one.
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
        voterListId: events.voterListId,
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
    const own = fromOrganizer && requested ? organizersAmong(votes, requested) : undefined;
    const holder =
      'token' in request ? request.voterTokens.holderAmong(people, request.token) : undefined;
    const named = ({ person, cast }: (typeof voters)[number]) => {
      if (holder) return person === holder;
      if (requested !== undefined && cast?.emailFingerprint === requested) return true;
      if ('token' in request) return cast?.tokenHash === hashCapabilityToken(request.token);
      const name = person?.name ?? cast?.name ?? null;
      return 'name' in request && name !== null && sameVoterName(name, request.name);
    };
    const matches: typeof voters = own ? [{ cast: own }] : voters.filter(named);
    const listed = matches.find(({ person }) => person)?.person;
    const savedAs = 'name' in request ? request.name : listed?.name;
    const saved =
      event.voterListId !== null && savedAs !== undefined
        ? await personOnSavedList(tx, event.voterListId, savedAs)
        : undefined;
    // Whoever is on the saved list alone is somebody else than the organizer, whose vote may have
    // that name too: in an event with a list, a vote of nobody on it is the organizer's.
    const count = matches.length + (saved && !listed ? 1 : 0);
    if (count > 1) return { outcome: 'several', title, count };
    const [match] = matches;
    const { person, cast }: (typeof voters)[number] = match ?? {};
    const fingerprint = match?.cast ? match.cast.emailFingerprint : requested;
    const proofs =
      fingerprint != null &&
      and(eq(emailProofs.eventId, event.id), eq(emailProofs.emailFingerprint, fingerprint));
    if (!match && !saved && !(proofs && (await tx.$count(emailProofs, proofs)) > 0)) {
      if (fromOrganizer && !asksForEmail) return { outcome: 'organizer without vote', title };
      const withAList = event.voterListId !== null && ({ hasVoterList: true } as const);
      return { outcome: 'no vote', title, ...withAList };
    }

    const identified = {
      title,
      vote: cast ? { name: cast.name, castAt: cast.castAt } : null,
      ...(person && { listed: person.name }),
      ...(saved && { saved: saved.name }),
    };
    if (!confirmed) return { outcome: 'found', ...identified };
    // Its answers go with it (their key cascades), and its voter only after it: the key of the vote
    // keeps whoever has one.
    if (cast) await tx.delete(participations).where(eq(participations.id, cast.id));
    if (person) await tx.delete(eventVoters).where(eq(eventVoters.id, person.id));
    await saved?.takeOff();
    if (proofs) await tx.delete(emailProofs).where(proofs);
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
