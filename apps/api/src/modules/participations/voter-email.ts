import {
  confirmEmailEndpoint,
  sendVoterCodeEndpoint,
  type EmailConfirmed,
  type ErrorResponse,
  type SignInCodeSent,
} from '@qando/contracts';
import { currentState } from '@qando/domain';
import express, { Router, type Request, type Response } from 'express';
import { hashCapabilityToken } from '../../capability-token.js';
import { noStore } from '../../http/no-store.js';
import { requestLimit } from '../../http/rate-limit.js';
import { contractBroken, readRequest } from '../../http/read-request.js';
import { routePath } from '../../http/route-path.js';
import { ownPagesOnly, type Sessions } from '../../http/session.js';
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

/**
 * Port to the codes that confirm a voter's email. They follow the rules of signing in's (10
 * minutes, 5 wrong tries, the last one good until a new one is delivered) and open no session.
 * `voter` is the fingerprint of the email in the event, so a code holds for that event alone.
 */
export interface VoterCodes {
  /** A delivery that failed is logged and answered, never thrown. */
  send(voter: string, email: string): Promise<CodeDelivery>;
  /** The right code is used up with what `work` stores: both or neither. */
  redeem<T>(
    voter: string,
    code: string,
    work: (ballot: Ballot) => Promise<T>,
  ): Promise<T | CodeRefusal>;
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

async function confirmed(ballot: Ballot, eventId: string, voter: string): Promise<Confirmation> {
  const cast = await ballot.participationOf(eventId, voter);
  return { status: 'confirmed', answer: { vote: cast ? myVote(cast.vote) : null } };
}

async function confirmEmail(
  { participations, codes, fingerprintOf }: VoterEmailDependencies,
  publicId: string,
  token: string,
  email: string,
  code: string | undefined,
): Promise<Confirmation | CodeRefusal> {
  const tokenHash = hashCapabilityToken(token);
  // Before the code is tried, as it is good once: a repeated send, after a lost answer, would find
  // it used up.
  const before = await participations.transaction(async (ballot) => {
    const lookup = await eventAskingForEmail(ballot, publicId);
    if (lookup.status !== 'found') return lookup;
    const { id } = lookup.event;
    const voter = fingerprintOf(id, email);
    const held = await ballot.confirmedEmail(id, tokenHash);
    if (held === undefined) return { status: 'to-confirm', voter } as const;
    return held === voter ? confirmed(ballot, id, voter) : ({ status: 'token-taken' } as const);
  });
  if (before.status !== 'to-confirm') return before;

  const { voter } = before;
  const confirm = async (ballot: Ballot): Promise<Confirmation> => {
    const lookup = await eventAskingForEmail(ballot, publicId);
    if (lookup.status !== 'found') return lookup;
    const { id } = lookup.event;
    return (await ballot.confirmEmail(id, tokenHash, voter))
      ? confirmed(ballot, id, voter)
      : { status: 'token-taken' };
  };
  return code === undefined
    ? participations.transaction(confirm)
    : codes.redeem(voter, code, confirm);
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

  const signedInWith = async (email: string, { headers }: Request, response: Response) => {
    if (!(await sessions.carried(headers))) return false;
    const { account, renewedCookies } = await sessions.read(headers);
    response.append('Set-Cookie', [...renewedCookies]);
    return account?.email === email;
  };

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
      await sendCode(response, email, () => codes.send(fingerprintOf(event.id, email), email));
    },
  );

  router.post(
    routePath(confirmEmailEndpoint),
    noStore,
    fromOwnPages,
    requestLimit({ limit: triesPerAddress, windowMs: triesWindowMs }),
    express.json({ limit: bodyLimit }),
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
      if (code === undefined && !(await signedInWith(email, request, response))) {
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
              message: 'The token has confirmed another email',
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

  return router;
}
