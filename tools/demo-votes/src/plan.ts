// The votes a demonstration sends: one winner, decided by "preferred" among options everyone can
// attend, and up to two alternatives, so that the results page shows all it can.

import type { VoteState } from '@qando/domain';

/** An option of the event, known by its ID. */
interface Planned {
  readonly id: string;
}

/** The votes to send and the results they make. */
export interface VotePlan<O extends Planned> {
  readonly winner: O;
  /** The options as well attended as the winner, as the results list them: the earlier first. */
  readonly alternatives: readonly O[];
  /** One per voter; each answers every option once, in the event's order. */
  readonly votes: readonly Readonly<Record<string, VoteState>>[];
}

/**
 * The votes of `voters` people (3 to 30) that make `winner`, one of `options` (the event's options
 * in its order, each answered by its ID), the only winner, with the two options nearest it as its alternatives (one
 * with two options, none with one).
 *
 * Everyone can attend the winner and its alternatives; at most one of them is each voter's
 * preferred: about half the voters prefer the winner, a third the first alternative and a sixth
 * the second, so the winner leads and, from four voters on, each alternative has a preferred of
 * its own. Every other option is attended by some voters and not by at least one, fewer the
 * further it comes in the event's order, starting again once one voter is left.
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
  const votes = Array.from({ length: voters }, (_, voter) =>
    Object.fromEntries(
      options.map(({ id }): [string, VoteState] => {
        if (top.includes(id)) return [id, preferred[voter] === id ? 'preferred' : 'available'];
        return [id, attends(others.indexOf(id), voter, voters)];
      }),
    ),
  );
  return { winner, alternatives, votes };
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
 * Whether a voter can attend the `other`-th option outside the top: `voters - 1` of them for the
 * first, one fewer for each next, starting again after one; each starts one voter later.
 */
function attends(other: number, voter: number, voters: number): VoteState {
  const attending = voters - 1 - (other % (voters - 1));
  const turn = (((voter - other) % voters) + voters) % voters;
  return turn < attending ? 'available' : 'unavailable';
}
