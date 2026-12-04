// The demonstration's votes, sent to an event through its voting link as the voting page sends
// them: the public API, one vote per person, each with a token of its own.

import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';

import {
  castVoteEndpoint,
  errorResponseOf,
  publicEventEndpoint,
  publicEventSchema,
  urlOf,
  type Option,
  type PublicEvent,
} from '@qando/contracts';
import { isValidVoterName, sameVoterName } from '@qando/domain';

import { planVotes, type VotePlan } from './plan.ts';
import { optionLabel, texts } from './texts.ts';

/** What the run reaches outside itself: the network, the terminal and the time. */
export interface Edges {
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly print: (line: string) => void;
  readonly wait: (milliseconds: number) => Promise<void>;
}

/** The voters' names when none are given, as many as `--people` asks, in this order. */
const DEFAULT_NAMES = [
  'Lucía',
  'Marcos',
  'Carmen',
  'Javier',
  'Elena',
  'Pablo',
  'Sofía',
  'Diego',
  'Laura',
  'Álvaro',
  'Marta',
  'Hugo',
  'Paula',
  'Daniel',
  'Irene',
  'Adrián',
  'Clara',
  'Sergio',
  'Nuria',
  'Raúl',
  'Alba',
  'Iván',
  'Sara',
  'Rubén',
  'Julia',
  'Óscar',
  'Noelia',
  'Andrés',
  'Inés',
  'Tomás',
];
const DEFAULT_PEOPLE = 6;
const FEWEST_PEOPLE = 3;
const MOST_PEOPLE = 30;
/** A vote's token: 128 random bits, as the voting page makes it. */
const TOKEN_BYTES = 16;
/** How many times a request told to wait, or a vote whose answer is lost, is sent again. */
const MOST_WAITS = 3;
/** When qando does not say how long to wait. */
const DEFAULT_WAIT_SECONDS = 60;
/**
 * From this status on a vote's answer is lost: qando failed, or a proxy in front of it answered
 * for it (Render's 502–504, Cloudflare's 52x), and the vote may still be stored.
 */
const LOST_FROM = 500;
/** The wait before a vote whose answer was lost is sent again. */
const LOST_WAIT_SECONDS = 5;

/** Why the run stops before sending a vote; `lines` say it. */
class Refusal extends Error {
  readonly lines: readonly string[];

  constructor(lines: readonly string[]) {
    super();
    this.lines = lines;
  }
}

/**
 * Reads the event of the voting link in `args`, sends the votes that make the option `--gana`
 * names (the second without it) the winner, and prints them, the result and how to vote live
 * without changing it. Answers the process's exit code: 0 once every vote was sent, 1 when it
 * refused (the arguments, a closed or cancelled event) or stopped midway (and says how many votes
 * were sent).
 */
export async function demoVotes(args: readonly string[], edges: Edges): Promise<number> {
  try {
    const request = readArguments(args);
    const { event, origin } = await readEvent(request.origin, request.id, edges);
    return await vote(event, { ...request, origin }, edges);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    for (const line of error.lines) edges.print(line);
    return 1;
  }
}

interface Request {
  readonly origin: string;
  readonly id: string;
  readonly names: readonly string[] | undefined;
  readonly people: number;
  readonly winner: string | undefined;
}

const OPTIONS = {
  names: { type: 'string' },
  people: { type: 'string' },
  gana: { type: 'string' },
} as const;

type OptionName = keyof typeof OPTIONS;

function readArguments(args: readonly string[]): Request {
  const refuse = (message: string) => new Refusal([message, texts.usage]);
  // Read loosely, so that the tool, not the parser, says what is wrong, in its own words.
  const { positionals, tokens } = parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: false,
    tokens: true,
    options: OPTIONS,
  });
  const values: Partial<Record<OptionName, string>> = {};
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (!Object.hasOwn(OPTIONS, token.name)) throw refuse(texts.unknownOption(token.rawName));
    if (token.value === undefined) throw refuse(texts.missingValue(token.rawName));
    values[token.name as OptionName] = token.value;
  }
  const [link, extra] = positionals;
  if (link === undefined) throw refuse(texts.missingLink);
  if (extra !== undefined) throw refuse(texts.extraArgument(extra));
  const voting = votingLink(link);
  if (voting === undefined) throw refuse(texts.notAVotingLink(link));

  const { names, people, gana } = values;
  if (names !== undefined && people !== undefined) throw refuse(texts.bothCounts);
  return {
    ...voting,
    names: names === undefined ? undefined : namesOf(names, refuse),
    people: people === undefined ? DEFAULT_PEOPLE : peopleOf(people, refuse),
    winner: gana,
  };
}

/**
 * The origin and the participation ID of a link `…/vote/<id>`, or `undefined`. A link without its
 * protocol, as the pages show it (`qando.app/vote/<id>`), is read as `https`.
 */
function votingLink(link: string): { origin: string; id: string } | undefined {
  const written = URL.canParse(link) ? link : `https://${link}`;
  if (!URL.canParse(written)) return undefined;
  const url = new URL(written);
  const id = /^\/vote\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  return id === undefined ? undefined : { origin: url.origin, id };
}

function namesOf(list: string, refuse: (message: string) => Refusal): string[] {
  const names = list
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  const invalid = names.find((name) => !isValidVoterName(name));
  if (invalid !== undefined) throw refuse(texts.invalidName(invalid));
  if (names.length < FEWEST_PEOPLE || names.length > MOST_PEOPLE) {
    throw refuse(texts.nameCount(names.length));
  }
  const repeated = names.find((name, index) =>
    names.slice(0, index).some((before) => sameVoterName(before, name)),
  );
  if (repeated !== undefined) throw refuse(texts.repeatedName(repeated));
  return names;
}

function peopleOf(value: string, refuse: (message: string) => Refusal): number {
  const people = wholeNumber(value);
  if (!(people >= FEWEST_PEOPLE && people <= MOST_PEOPLE)) throw refuse(texts.invalidPeople(value));
  return people;
}

/** The number a value of digits writes; `NaN` for anything else. */
function wholeNumber(value: string): number {
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

/**
 * The event, and the origin that answered it: a link that redirects (`http://`, `www.`) is
 * followed there, so the votes go where the event is read, never through a redirect, which would
 * turn each into a `GET` without its body.
 */
async function readEvent(
  origin: string,
  id: string,
  edges: Edges,
): Promise<{ event: PublicEvent; origin: string }> {
  const url = origin + urlOf(publicEventEndpoint, { id });
  const answer = await send(url, edges).catch((error: unknown) => {
    throw new Refusal([texts.unreachable(origin, reasonOf(error))]);
  });
  const event = answer.status === 200 ? readable(answer.body) : undefined;
  if (event !== undefined) {
    return {
      event: refuseClosed(event),
      origin: new URL(answer.url === '' ? url : answer.url).origin,
    };
  }
  const error = errorResponseOf(publicEventEndpoint, answer.status, answer.body);
  if (error?.status === 404) throw new Refusal([texts.notFound]);
  if (error?.status === 410) throw new Refusal([texts.cancelled(error.body.error.title)]);
  throw new Refusal([texts.unreadEvent(answer.status)]);
}

/** The event a 200 carries, or `undefined` when its body breaks the contract. */
function readable(body: unknown): PublicEvent | undefined {
  const event = publicEventSchema.safeParse(body);
  return event.success ? event.data : undefined;
}

function refuseClosed(event: PublicEvent): PublicEvent {
  if (event.state === 'closed') throw new Refusal([texts.closed(event.title)]);
  if (event.state === 'confirmed') throw new Refusal([texts.confirmed(event.title)]);
  return event;
}

async function vote(event: PublicEvent, request: Request, edges: Edges): Promise<number> {
  const names = request.names ?? DEFAULT_NAMES.slice(0, request.people);
  const voters = names.length;
  const labels = event.anonymous ? names.map((_, index) => texts.person(index + 1)) : names;
  const width = Math.max(...labels.map((label) => label.length));
  const plan = planVotes(event.options, voters, winnerOf(event, request.winner));
  printPlan(event, plan, voters, edges);

  const url = request.origin + urlOf(castVoteEndpoint, { id: request.id });
  for (const [voter, votes] of plan.votes.entries()) {
    const label = labels[voter] ?? '';
    const body = event.anonymous ? { votes } : { name: label, votes };
    const stop = await sent(url, body, label, request.origin, edges);
    if (stop !== undefined) {
      edges.print('');
      edges.print(texts.stopped(stop.reason, voter, voters, stop.maybeStored ? label : undefined));
      return 1;
    }
    // A vote answers the options in the event's order.
    edges.print(texts.voteLine(label.padEnd(width), Object.values(votes)));
  }
  printOutcome(event, plan, voters, edges);
  return 0;
}

/** The option that wins: the one `--gana` names by its place in the event's order, or the second. */
function winnerOf(event: PublicEvent, value: string | undefined): Option {
  const place = value === undefined ? Math.min(2, event.options.length) : wholeNumber(value);
  const winner = event.options[place - 1];
  if (winner !== undefined) return winner;
  throw new Refusal([
    value === undefined
      ? texts.noOptions(event.title)
      : texts.invalidWinner(value, event.options.length),
  ]);
}

function printPlan(event: PublicEvent, plan: VotePlan<Option>, voters: number, edges: Edges): void {
  const header = texts.header(event.title, event.organizerName, event.options.length, voters);
  edges.print(event.anonymous ? `${header} ${texts.anonymous}` : header);
  for (const [index, option] of event.options.entries()) {
    const role =
      option === plan.winner
        ? 'winner'
        : plan.alternatives.includes(option)
          ? 'alternative'
          : 'other';
    edges.print(texts.optionLine(index + 1, optionLabel(option), role));
  }
  if (event.options.length < 3) edges.print(texts.fewOptions(event.options.length));
  edges.print('');
}

/** Why the run stops at a vote, and whether that vote may be stored all the same. */
interface Stop {
  readonly reason: string;
  readonly maybeStored: boolean;
}

/**
 * Sends one vote of `voter`: `undefined` once it is stored, or why the run stops there. A vote
 * whose answer is lost (the network failed, or qando or the proxies in front of it answered
 * 500 or above) may be stored: it is sent again with the same token, which stores nothing twice,
 * up to `MOST_WAITS` times, and from then on may be stored whatever stops the run.
 */
async function sent(
  url: string,
  body: object,
  voter: string,
  origin: string,
  edges: Edges,
): Promise<Stop | undefined> {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const init = {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-vote-token': token },
    body: JSON.stringify(body),
  };
  let lost = '';
  for (let tries = 0; tries <= MOST_WAITS; tries += 1) {
    if (tries > 0) {
      edges.print(texts.noAnswer(LOST_WAIT_SECONDS));
      await edges.wait(LOST_WAIT_SECONDS * 1000);
    }
    const answer = await send(url, edges, init).catch((error: unknown) => {
      lost = texts.unreachable(origin, reasonOf(error));
      return undefined;
    });
    if (answer !== undefined && answer.status < LOST_FROM) {
      const reason = whyStopped(answer, voter);
      return reason === undefined ? undefined : { reason, maybeStored: tries > 0 };
    }
    if (answer !== undefined) lost = texts.answered(answer.status);
  }
  return { reason: lost, maybeStored: true };
}

/** Why a vote's answer stops the run: `undefined` once the vote is stored. */
function whyStopped(answer: { status: number; body: unknown }, voter: string): string | undefined {
  if (answer.status === 201) return undefined;
  if (answer.status === 429) return texts.tooManyRequests;
  const conflict = errorResponseOf(castVoteEndpoint, answer.status, answer.body);
  if (conflict?.status === 409) {
    return conflict.body.error.code === 'VOTING_CLOSED' ? texts.votingClosed : texts.optionsChanged;
  }
  return texts.rejected(voter, answer.status);
}

/**
 * Sends a request and answers its status and JSON body; a "too many requests" is sent again
 * after the wait qando asks for, up to `MOST_WAITS` times, and answered as it is after that.
 */
async function send(
  url: string,
  edges: Edges,
  init?: RequestInit,
): Promise<{ status: number; body: unknown; url: string }> {
  for (let waits = 0; ; waits += 1) {
    const response = await edges.fetch(url, init);
    if (response.status !== 429 || waits === MOST_WAITS) {
      const body: unknown = await response.json().catch(() => undefined);
      return { status: response.status, body, url: response.url };
    }
    // No header reads as 0, anything but a number as NaN: both wait the default.
    const asked = Number(response.headers.get('retry-after'));
    const seconds = asked >= 1 ? asked : DEFAULT_WAIT_SECONDS;
    edges.print(texts.waiting(seconds));
    await edges.wait(seconds * 1000);
  }
}

/**
 * Why a request did not reach qando: the network's own reason when it gives one, or its code
 * when the reason has no words (a refused connection to a local address).
 */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  if (!(cause instanceof Error)) return error.message;
  if (cause.message !== '') return cause.message;
  const { code } = cause as { code?: unknown };
  return typeof code === 'string' ? code : error.message;
}

function printOutcome(
  event: PublicEvent,
  plan: VotePlan<Option>,
  voters: number,
  edges: Edges,
): void {
  const placed = (option: Option) => ({
    place: event.options.indexOf(option) + 1,
    label: optionLabel(option),
    preferred: plan.votes.filter((votes) => votes[option.id] === 'preferred').length,
  });
  const winner = placed(plan.winner);
  const top = [winner.place, ...plan.alternatives.map((option) => placed(option).place)];
  edges.print('');
  edges.print(texts.outcome(voters, winner, plan.alternatives.map(placed), plan.notAttending));
  edges.print('');
  const others = event.options.length > top.length;
  for (const line of texts.liveVote(
    top.sort((a, b) => a - b),
    others,
    winner.place,
  )) {
    edges.print(line);
  }
}
