import { type ErrorResponse } from '@qando/contracts';
import {
  castVoteEndpoint,
  editVoteEndpoint,
  myVoteEndpoint,
  type MyVote,
  type VoterIdentity,
  type VoteCast,
  type VoteProblemDetail,
} from '@qando/contracts/public-events';
import {
  currentState,
  validateVote,
  type StoredEventState,
  type ValidVote,
  type VoteInput,
  type VotingEvent,
} from '@qando/domain';
import express, { Router, type Response } from 'express';
import { hashCapabilityToken } from '../../capability-token.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';

export type StoredVotingEvent = VotingEvent &
  StoredEventState & { readonly id: string; readonly voterIdentity: VoterIdentity };

export type VotingEventLookup =
  | { readonly status: 'found'; readonly event: StoredVotingEvent }
  | { readonly status: 'cancelled'; readonly title: string }
  | { readonly status: 'missing' };

export type NoSuchEvent = Exclude<VotingEventLookup, { status: 'found' }>;

export interface StoredParticipation {
  readonly id: string;
  readonly eventId: string;
  readonly vote: ValidVote;
  readonly byOrganizer: boolean;
}

export interface EmailProof {
  readonly eventId: string;
  readonly emailFingerprint: string;
}

export interface Ballot {
  /**
   * The event of a participation link, locked until the transaction ends so the organizer cannot
   * close voting, confirm a date or replace the options in between.
   */
  event(publicId: string): Promise<VotingEventLookup>;
  /** The participation cast with the token that has this hash, in whichever event. */
  participation(tokenHash: string): Promise<StoredParticipation | undefined>;
  /** The email the token has confirmed, in whichever event. */
  proof(tokenHash: string): Promise<EmailProof | undefined>;
  /**
   * False, storing nothing, when the token has confirmed another email here, or any email in
   * another event.
   */
  confirmEmail(eventId: string, tokenHash: string, emailFingerprint: string): Promise<boolean>;
  participationOf(
    eventId: string,
    emailFingerprint: string,
  ): Promise<StoredParticipation | undefined>;
  /**
   * Stores the vote under the token's hash and answers its ID. Undefined, with nothing stored, when
   * another send has stored one meanwhile with this hash or this email.
   */
  add(
    eventId: string,
    tokenHash: string,
    vote: ValidVote,
    emailFingerprint?: string,
  ): Promise<string | undefined>;
  /**
   * Edits of the same participation running at the same time are applied one after the other:
   * the last one wins.
   */
  replace(eventId: string, participationId: string, vote: ValidVote): Promise<void>;
}

/** Port to the stored participations. */
export interface Participations {
  transaction<T>(work: (ballot: Ballot) => Promise<T>): Promise<T>;
}

type Refusal =
  | { readonly status: 'rejected'; readonly problems: readonly VoteProblemDetail[] }
  | { readonly status: 'closed' }
  | { readonly status: 'other-options' }
  | { readonly status: 'forbidden' }
  | { readonly status: 'email-not-confirmed' }
  | { readonly status: 'already-voted' }
  | NoSuchEvent;

/**
 * `now` is read once the event is locked: the request may have waited past the deadline for it.
 */
function accept(
  event: StoredVotingEvent,
  now: Date,
  input: VoteInput,
): Refusal | { readonly status: 'valid'; readonly vote: ValidVote } {
  if (currentState(event, now) !== 'open') return { status: 'closed' };
  const validation = validateVote(event, input);
  return validation.status === 'invalid'
    ? { status: 'rejected', problems: validation.problems }
    : validation;
}

/**
 * A repeated send (double click, retry after a lost answer, another tab) gets the first vote's ID,
 * whatever its body or the event's state now: the voter already holds the token, so the vote is
 * theirs to edit, not to cast again.
 */
async function castVote(
  participations: Participations,
  now: () => Date,
  publicId: string,
  token: string,
  input: VoteInput,
): Promise<Refusal | { readonly status: 'cast'; readonly answer: VoteCast }> {
  const tokenHash = hashCapabilityToken(token);
  return participations.transaction(async (ballot) => {
    const lookup = await ballot.event(publicId);
    if (lookup.status !== 'found') return lookup;
    const { event } = lookup;

    const earlier = await ballot.participation(tokenHash);
    if (earlier) return repeatedCast(earlier, event);
    // The vote that stands in the way may be of this very token, sent twice at once and stored
    // since the look above.
    const castMeanwhile = async () => {
      const meanwhile = await ballot.participation(tokenHash);
      return meanwhile ? repeatedCast(meanwhile, event) : ({ status: 'already-voted' } as const);
    };

    let email: string | undefined;
    if (event.voterIdentity === 'verified') {
      email = await emailConfirmedIn(ballot, event, tokenHash);
      if (email === undefined) return { status: 'email-not-confirmed' };
      if (await ballot.participationOf(event.id, email)) return castMeanwhile();
    }

    const accepted = accept(event, now(), input);
    if (accepted.status !== 'valid') return accepted;
    const participationId = await ballot.add(event.id, tokenHash, accepted.vote, email);
    return participationId === undefined
      ? castMeanwhile()
      : { status: 'cast', answer: { participationId } };
  });
}

function repeatedCast(participation: StoredParticipation, event: StoredVotingEvent) {
  return participation.eventId === event.id
    ? ({ status: 'cast', answer: { participationId: participation.id, repeated: true } } as const)
    : ({ status: 'rejected', problems: [{ code: 'VOTE_TOKEN_TAKEN' }] } as const);
}

/**
 * A token without a vote in the event (none at all, or one of another event) is refused the same
 * way, so it learns nothing about either.
 */
async function yourVote(ballot: Ballot, publicId: string, token: string) {
  const lookup = await ballot.event(publicId);
  if (lookup.status !== 'found') return lookup;
  const participation = await voteHeldBy(ballot, lookup.event, hashCapabilityToken(token));
  if (participation?.eventId !== lookup.event.id) return { status: 'forbidden' } as const;
  return { status: 'yours', event: lookup.event, participation } as const;
}

async function emailConfirmedIn(ballot: Ballot, event: StoredVotingEvent, tokenHash: string) {
  const proof = await ballot.proof(tokenHash);
  return proof?.eventId === event.id ? proof.emailFingerprint : undefined;
}

async function voteHeldBy(ballot: Ballot, event: StoredVotingEvent, tokenHash: string) {
  if (event.voterIdentity !== 'verified') return ballot.participation(tokenHash);
  const email = await emailConfirmedIn(ballot, event, tokenHash);
  return email === undefined ? undefined : ballot.participationOf(event.id, email);
}

/** Whatever the event's state: closing voting hides no one's answer. */
async function readVote(
  participations: Participations,
  publicId: string,
  token: string,
): Promise<Refusal | { readonly status: 'yours'; readonly vote: MyVote }> {
  return participations.transaction(async (ballot) => {
    const access = await yourVote(ballot, publicId, token);
    if (access.status !== 'yours') return access;
    return { status: 'yours', vote: myVote(access.participation) };
  });
}

async function editVote(
  participations: Participations,
  now: () => Date,
  publicId: string,
  token: string,
  input: VoteInput,
): Promise<Refusal | { readonly status: 'yours'; readonly vote: MyVote }> {
  return participations.transaction(async (ballot) => {
    const access = await yourVote(ballot, publicId, token);
    if (access.status !== 'yours') return access;

    const accepted = accept(access.event, now(), input);
    if (accepted.status !== 'valid') return accepted;
    await ballot.replace(access.event.id, access.participation.id, accepted.vote);
    return { status: 'yours', vote: myVote({ ...access.participation, vote: accepted.vote }) };
  });
}

export function myVote({
  vote: { name, votes },
  byOrganizer,
}: Pick<StoredParticipation, 'vote' | 'byOrganizer'>): MyVote {
  return { ...(name !== null && { name }), votes, ...(byOrganizer && { byOrganizer }) };
}

type RefusalAnswer =
  | ErrorResponse<typeof castVoteEndpoint>
  | ErrorResponse<typeof myVoteEndpoint>
  | ErrorResponse<typeof editVoteEndpoint>;

function refusalAnswer(refusal: Refusal): RefusalAnswer {
  switch (refusal.status) {
    case 'rejected':
      return {
        status: 400,
        body: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The vote was rejected',
            details: [...refusal.problems],
          },
        },
      };
    case 'closed':
      return { status: 409, body: votingClosedBody };
    case 'already-voted':
      return {
        status: 409,
        body: {
          error: {
            code: 'ALREADY_VOTED',
            message: 'The email has a vote in the event, cast with another token',
            details: [],
          },
        },
      };
    case 'email-not-confirmed':
      return {
        status: 403,
        body: {
          error: {
            code: 'EMAIL_NOT_CONFIRMED',
            message: 'The event asks for an email, and the token has confirmed none',
            details: [],
          },
        },
      };
    case 'other-options':
      return {
        status: 409,
        body: {
          error: {
            code: 'OPTIONS_CHANGED',
            message: 'The options were replaced since the page loaded',
            details: [],
          },
        },
      };
    case 'forbidden':
      return {
        status: 403,
        body: {
          error: {
            code: 'FORBIDDEN',
            message: 'The token holds no vote of this event',
            details: [],
          },
        },
      };
    case 'cancelled':
    case 'missing':
      return noEventAnswer(refusal);
  }
}

export const votingClosedBody = {
  error: { code: 'VOTING_CLOSED', message: 'Voting is closed', details: [] as unknown[] },
} as const;

export function noEventAnswer(lookup: NoSuchEvent) {
  return lookup.status === 'cancelled'
    ? ({
        status: 410,
        body: {
          error: {
            code: 'EVENT_CANCELLED',
            message: 'The event was cancelled',
            details: [] as unknown[],
            title: lookup.title,
          },
        },
      } as const)
    : ({
        status: 404,
        body: {
          error: {
            code: 'NOT_FOUND',
            message: 'No event has this participation link',
            details: [] as unknown[],
          },
        },
      } as const);
}

/** A vote is a name and at most sixty states: far below this, so nothing larger is read. */
const bodyLimit = '16kb';

export function participationsRouter(participations: Participations, now: () => Date): Router {
  const router = Router();
  router.use(routePath(castVoteEndpoint), (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.post(
    routePath(castVoteEndpoint),
    express.json({ limit: bodyLimit }),
    async (request, response: Response<VoteCast | RefusalAnswer['body']>) => {
      const read = readRequest(castVoteEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const outcome = await castVote(
        participations,
        now,
        read.params.id,
        read.headers['x-vote-token'],
        read.body,
      );
      if (outcome.status === 'cast') {
        response.status(201).json(outcome.answer);
        return;
      }
      const refused = refusalAnswer(outcome);
      response.status(refused.status).json(refused.body);
    },
  );

  router.get(
    routePath(myVoteEndpoint),
    async (request, response: Response<MyVote | RefusalAnswer['body']>) => {
      const read = readRequest(myVoteEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const outcome = await readVote(participations, read.params.id, read.headers['x-vote-token']);
      if (outcome.status === 'yours') {
        response.status(200).json(outcome.vote);
        return;
      }
      const refused = refusalAnswer(outcome);
      response.status(refused.status).json(refused.body);
    },
  );

  router.put(
    routePath(editVoteEndpoint),
    express.json({ limit: bodyLimit }),
    async (request, response: Response<MyVote | RefusalAnswer['body']>) => {
      const read = readRequest(editVoteEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const outcome = await editVote(
        participations,
        now,
        read.params.id,
        read.headers['x-vote-token'],
        read.body,
      );
      if (outcome.status === 'yours') {
        response.status(200).json(outcome.vote);
        return;
      }
      const refused = refusalAnswer(outcome);
      response.status(refused.status).json(refused.body);
    },
  );

  return router;
}
