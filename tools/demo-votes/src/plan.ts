// The votes a demonstration sends: one winner, decided by "preferred" among the best attended
// options, and up to two alternatives, so that the results page shows all it can, who does not
// attend included.

import type { VoteState } from '@qando/domain';

/** One voter in this many, at least one, cannot attend the winner, and as many each alternative. */
const NOT_ATTENDING_ONE_IN = 10;

/** An option of the event, known by its ID. */
interface Planned {
  readonly id: string;
}

/** The votes to send and the results they make. */
export interface VotePlan<O extends Planned> {
  readonly winner: O;
  /** The options as well attended as the winner, as the results list them: the earlier first. */
  readonly alternatives: readonly O[];
  /** How many voters cannot attend the winner, and each alternative. */
  readonly notAttending: number;
  /** One per voter; each answers every option once, in the event's order. */
  readonly votes: readonly Readonly<Record<string, VoteState>>[];
}

/**
 * The votes of `voters` people (3 to 30) that make `winner`, one of `options` (the event's options
 * in its order, each answered by its ID), the only winner, with the two options nearest it as its alternatives (one
 * with two options, none with one).
 *
 * One voter in ten, at least one, cannot attend the winner, and as many each alternative: the last
 * voters the winner, the first the first alternative, the next the second, never one voter two of
 * them, so the three are equally attended. At most one of the three is each voter's preferred:
 * about half the voters prefer the winner, a third the first alternative and a sixth the second,
 * so the winner leads and, from four voters on, each alternative has a preferred of its own. Every
 * other option is attended by fewer than the three and by at least one voter, fewer the further it
 * comes in the event's order, starting again once one voter is left.
 *
 * A vote that follows the same rule (any of the three, the winner preferred or none, every other
 * option unavailable) changes neither the winner nor the alternatives, whenever it is cast.
 */
export function planVotes<O extends Planned>(
  options: readonly O[],
  voters: number,
  winner: O,
): VotePlan<O> {
  const alternatives = nearest(options, winner);
  const top = [winner, ...alternatives].map(({ id }) => id);
  const others = options.map(({ id }) => id).filter((id) => !top.includes(id));
  const preferred = preferredOf(voters, top);
  const notAttending = Math.ceil(voters / NOT_ATTENDING_ONE_IN);
  const missing = missingOf(voters, notAttending, top);
  const votes = Array.from({ length: voters }, (_, voter) =>
    Object.fromEntries(
      options.map(({ id }): [string, VoteState] => {
        if (missing[voter] === id) return [id, 'unavailable'];
        if (top.includes(id)) return [id, preferred[voter] === id ? 'preferred' : 'available'];
        return [id, attends(others.indexOf(id), voter, voters, voters - notAttending)];
      }),
    ),
  );
  return { winner, alternatives, notAttending, votes };
}

/** The two options nearest the winner (on a tie, the earlier), in the event's order. */
function nearest<O extends Planned>(options: readonly O[], winner: O): O[] {
  const place = options.findIndex(({ id }) => id === winner.id);
  return options
    .map((option, index) => ({ option, index, distance: Math.abs(index - place) }))
    .filter(({ index }) => index !== place)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 2)
    .sort((a, b) => a.index - b.index)
    .map(({ option }) => option);
}

/**
 * Each voter's preferred option among `top` (winner first), in turn; `undefined` for none. The
 * turns past the last voter are left out: three voters leave the second alternative none.
 */
function preferredOf(voters: number, top: readonly string[]): (string | undefined)[] {
  const second = Math.max(1, Math.floor(voters / 6));
  const first = Math.max(second, Math.floor(voters / 3));
  const winner = Math.max(first + 1, Math.floor(voters / 2));
  return [winner, first, second].flatMap((count, rank) =>
    Array.from({ length: count }, () => top[rank]),
  );
}

/**
 * The option among `top` (winner first) each voter cannot attend; `undefined` for none. `count`
 * voters each: the last the winner, the first the first alternative, the next the second. About
 * half the voters, the first, prefer the winner, more than `2 × count`, and the last prefer an
 * alternative or none, so nobody misses the option they prefer.
 */
function missingOf(voters: number, count: number, top: readonly string[]): (string | undefined)[] {
  const [winner, ...alternatives] = top;
  const missing = Array.from({ length: voters }, (): string | undefined => undefined);
  for (let turn = 0; turn < count; turn += 1) {
    missing[voters - 1 - turn] = winner;
    for (const [rank, alternative] of alternatives.entries()) {
      missing[rank * count + turn] = alternative;
    }
  }
  return missing;
}

/**
 * Whether a voter can attend the `other`-th option outside the top, when the top is attended by
 * `best`: `best - 1` voters for the first, one fewer for each next, starting again after one; each
 * starts one voter later.
 */
function attends(other: number, voter: number, voters: number, best: number): VoteState {
  const attending = best - 1 - (other % (best - 1));
  const turn = (((voter - other) % voters) + voters) % voters;
  return turn < attending ? 'available' : 'unavailable';
}
