import {
  accountVoteEndpoint,
  confirmEmailEndpoint,
  sendVoterCodeEndpoint,
  type AccountVote,
  type EmailConfirmed,
  type ErrorResponse,
  type MyVote,
  type SignInCodeSent,
} from '@qando/contracts';
import { currentState } from '@qando/domain';
import express, { Router, type Response } from 'express';
import { hashCapabilityToken } from '../../capability-token.js';
import { noStore } from '../../http/no-store.js';
import { requestLimit } from '../../http/rate-limit.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { ownPagesOnly, sessionReader, signedInEmail, type Sessions } from '../../http/session.js';
import { codeSending, type CodeDelivery } from '../auth/code-sending.js';
import { codeRefusalBody, type CodeRefusal } from '../auth/sign-in.js';
import {
  myVote,
  noEventAnswer,
  votingClosedBody,
  type Ballot,
  type NoSuchEvent,
  type Participations,
  type StoredVotingEvent,
} from './participations.js';
import { mailboxOf } from './voter-fingerprints.js';

/**
 * Port to the codes that confirm a voter's email. They follow the rules of signing in's (10
 * minutes, 5 wrong tries, the last one good until a new one is delivered) and open no session.
 * `voter` is the fingerprint of the email in the event, so a code holds for that event alone.
 */
export interface VoterCodes {
  /** A delivery that failed is logged and answered, never thrown. */
  send(voter: string, email: string): Promise<CodeDelivery>;
  /**
   * Runs `work` in one transaction, one at a time for each voter. `useUp` tries the code: it
   * answers why it is refused, a wrong try counted, or nothing once the right one is used up,
   * which only a `work` that throws gives back.
   */
  redeem<T>(
    voter: string,
    work: (ballot: Ballot, useUp: (code: string) => Promise<CodeRefusal | undefined>) => Promise<T>,
  ): Promise<T>;
}

export interface VoterEmailDependencies {
  readonly participations: Participations;
  readonly codes: VoterCodes;
  readonly fingerprintOf: (eventId: string, email: string) => string;
  readonly sessions: Sessions;
  readonly now: () => Date;
}

type Confirmation =
  | { readonly status: 'confirmed'; readonly answer: EmailConfirmed }
  | { readonly status: 'token-taken' }
  | NoSuchEvent;

async function eventAskingForEmail(
  ballot: Ballot,
  publicId: string,
): Promise<NoSuchEvent | { readonly status: 'found'; readonly event: StoredVotingEvent }> {
  const lookup = await ballot.event(publicId);
  return lookup.status === 'found' && lookup.event.voterIdentity !== 'verified'
    ? { status: 'missing' }
    : lookup;
}

async function voteOf(ballot: Ballot, eventId: string, voter: string): Promise<MyVote | null> {
  const cast = await ballot.participationOf(eventId, voter);
  return cast ? myVote(cast.vote) : null;
}

async function confirmed(ballot: Ballot, eventId: string, voter: string): Promise<Confirmation> {
  return { status: 'confirmed', answer: { vote: await voteOf(ballot, eventId, voter) } };
}

/** Thrown and not answered, as only a failure gives back the code used up. */
class TokenTakenMeanwhile extends Error {}

async function confirmEmail(
  { participations, codes, fingerprintOf }: VoterEmailDependencies,
  publicId: string,
  token: string,
  email: string,
  code: string | undefined,
): Promise<Confirmation | CodeRefusal> {
  const tokenHash = hashCapabilityToken(token);
  const asked = await participations.transaction((ballot) => eventAskingForEmail(ballot, publicId));
  if (asked.status !== 'found') return asked;
  const voter = fingerprintOf(asked.event.id, email);

  const confirm = async (
    ballot: Ballot,
    refusalOfCode: () => Promise<CodeRefusal | undefined>,
  ): Promise<Confirmation | CodeRefusal> => {
    const lookup = await eventAskingForEmail(ballot, publicId);
    if (lookup.status !== 'found') return lookup;
    const { id } = lookup.event;
    // The token before the code, which is good once: the same request sent again finds the code
    // used up, and a token that cannot be confirmed must not spend it.
    const proof = await ballot.proof(tokenHash);
    const cast = await ballot.participation(tokenHash);
    const votedElsewhere = cast !== undefined && cast.eventId !== id;
    if (proof?.emailFingerprint === voter && !votedElsewhere) return confirmed(ballot, id, voter);
    if (proof || cast) return { status: 'token-taken' };
    const refusal = await refusalOfCode();
    if (refusal) return refusal;
    if (!(await ballot.confirmEmail(id, tokenHash, voter))) throw new TokenTakenMeanwhile();
    return confirmed(ballot, id, voter);
  };
  try {
    return await (code === undefined
      ? participations.transaction((ballot) => confirm(ballot, () => Promise.resolve(undefined)))
      : codes.redeem(voter, (ballot, useUp) => confirm(ballot, () => useUp(code))));
  } catch (error) {
    if (error instanceof TokenTakenMeanwhile) return { status: 'token-taken' };
    throw error;
  }
}

const hourMs = 60 * 60_000;
/** More than signing in's 20: a whole office may vote at once from one address. */
const sendsPerAddressPerHour = 100;
/** As many for each code sent as signing in's. */
const triesPerAddress = 150;
const triesWindowMs = 15 * 60_000;
const bodyLimit = '1kb';

export function voterEmailRouter(dependencies: VoterEmailDependencies): Router {
  const { participations, codes, fingerprintOf, sessions, now } = dependencies;
  const router = Router();
  const fromOwnPages = ownPagesOnly(sessions);
  const sendCode = codeSending(now);

  router.post(
    routePath(sendVoterCodeEndpoint),
    noStore,
    fromOwnPages,
    requestLimit({ limit: sendsPerAddressPerHour, windowMs: hourMs }),
    express.json({ limit: bodyLimit }),
    async (
      request,
      response: Response<SignInCodeSent | ErrorResponse<typeof sendVoterCodeEndpoint>['body']>,
    ) => {
      const read = readRequest(sendVoterCodeEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const { email } = read.body;
      const lookup = await participations.transaction((ballot) =>
        eventAskingForEmail(ballot, read.params.id),
      );
      if (lookup.status !== 'found') {
        const { status, body } = noEventAnswer(lookup);
        response.status(status).json(body);
        return;
      }
      const { event } = lookup;
      if (currentState(event, now()) !== 'open') {
        response.status(409).json(votingClosedBody);
        return;
      }
      const voter = fingerprintOf(event.id, email);
      await sendCode(response, mailboxOf(email), () => codes.send(voter, email));
    },
  );

  router.post(
    routePath(confirmEmailEndpoint),
    noStore,
    fromOwnPages,
    requestLimit({ limit: triesPerAddress, windowMs: triesWindowMs }),
    express.json({ limit: bodyLimit }),
    ...sessionReader(sessions),
    async (
      request,
      response: Response<EmailConfirmed | ErrorResponse<typeof confirmEmailEndpoint>['body']>,
    ) => {
      const read = readRequest(confirmEmailEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const { email, code } = read.body;
      if (code === undefined && signedInEmail(request) !== email) {
        response.status(401).json({
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Without a code, the session must be of an account with this email',
            details: [],
          },
        });
        return;
      }
      const token = read.headers['x-vote-token'];
      const outcome = await confirmEmail(dependencies, read.params.id, token, email, code);
      switch (outcome.status) {
        case 'confirmed':
          response.status(200).json(outcome.answer);
          return;
        case 'token-taken':
          response.status(400).json({
            error: {
              code: 'VALIDATION_FAILED',
              message: 'The token has confirmed another email or is used in another event',
              details: [{ code: 'VOTE_TOKEN_TAKEN' }],
            },
          });
          return;
        case 'cancelled':
        case 'missing': {
          const { status, body } = noEventAnswer(outcome);
          response.status(status).json(body);
          return;
        }
        default:
          response.status(400).json(codeRefusalBody(outcome));
      }
    },
  );

  router.get(
    routePath(accountVoteEndpoint),
    noStore,
    ...sessionReader(sessions),
    async (
      request,
      response: Response<AccountVote | ErrorResponse<typeof accountVoteEndpoint>['body']>,
    ) => {
      const read = readRequest(accountVoteEndpoint, request);
      if (!read.ok) {
        response.status(400).json(contractBroken(read.problems));
        return;
      }
      const email = signedInEmail(request);
      if (email === undefined) {
        response.status(401).json({
          error: { code: 'UNAUTHENTICATED', message: 'This request needs a session', details: [] },
        });
        return;
      }
      const outcome = await participations.transaction(async (ballot) => {
        const lookup = await eventAskingForEmail(ballot, read.params.id);
        if (lookup.status !== 'found') return lookup;
        const { id } = lookup.event;
        return {
          status: 'read',
          vote: await voteOf(ballot, id, fingerprintOf(id, email)),
        } as const;
      });
      if (outcome.status === 'read') {
        response.status(200).json({ email, vote: outcome.vote });
        return;
      }
      const { status, body } = noEventAnswer(outcome);
      response.status(status).json(body);
    },
  );

  return router;
}
