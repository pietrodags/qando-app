import { resultsOf, type VoteState } from '@qando/domain';
import { describe, expect, it } from 'vitest';

import { planVotes as planOf } from './plan.ts';

/** A plan as these tests read it: the options by their IDs. */
interface VotePlan {
  readonly winner: string;
  readonly alternatives: readonly string[];
  readonly votes: readonly Readonly<Record<string, VoteState>>[];
}

function planVotes(optionIds: readonly string[], voters: number, winner: string): VotePlan {
  const plan = planOf(
    optionIds.map((id) => ({ id })),
    voters,
    { id: winner },
  );
  return { ...plan, winner: plan.winner.id, alternatives: plan.alternatives.map(({ id }) => id) };
}

/** Option IDs as the event's order lists them: `o1`, `o2`… */
function options(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `o${String(index + 1)}`);
}

function preferredOn(plan: VotePlan, optionId: string): number {
  return plan.votes.filter((vote) => vote[optionId] === 'preferred').length;
}

function attendingOn(plan: VotePlan, optionId: string): number {
  return plan.votes.filter((vote) => vote[optionId] !== 'unavailable').length;
}

/** A live vote that follows the printed rule: the winner preferred, or no option preferred. */
function liveVote(
  plan: VotePlan,
  optionIds: readonly string[],
  preferWinner: boolean,
): Record<string, VoteState> {
  const top = new Set([plan.winner, ...plan.alternatives]);
  return Object.fromEntries(
    optionIds.map((optionId) => {
      if (!top.has(optionId)) return [optionId, 'unavailable'];
      return [optionId, preferWinner && optionId === plan.winner ? 'preferred' : 'available'];
    }),
  );
}

/** Every plan the tool can make: 1 to 20 options, 3 to 30 voters, every winner. */
function everyPlan(): { optionIds: string[]; voters: number; winner: string }[] {
  const cases = [];
  for (let count = 1; count <= 20; count += 1) {
    for (let voters = 3; voters <= 30; voters += 1) {
      for (const winner of options(count))
        cases.push({ optionIds: options(count), voters, winner });
    }
  }
  return cases;
}

describe('planVotes', () => {
  it('makes the chosen option the one winner, with up to two alternatives, for every plan', () => {
    for (const { optionIds, voters, winner } of everyPlan()) {
      const plan = planVotes(optionIds, voters, winner);
      const results = resultsOf(optionIds, plan.votes);
      const expected = { outcome: 'one', winner, alternatives: plan.alternatives };
      expect(
        {
          outcome: results.outcome,
          winner: results.winners.map(({ optionId }) => optionId).join(),
          alternatives: results.alternatives.map(({ optionId }) => optionId),
        },
        `${String(optionIds.length)} options, ${String(voters)} voters, ${winner} wins`,
      ).toEqual(expected);
      expect(plan.winner).toBe(winner);
      expect(plan.alternatives).toHaveLength(Math.min(2, optionIds.length - 1));
      expect(plan.votes).toHaveLength(voters);
    }
  });

  it('keeps its winner and alternatives with a live vote that follows the rule, before or after', () => {
    for (const { optionIds, voters, winner } of everyPlan()) {
      const plan = planVotes(optionIds, voters, winner);
      for (const preferWinner of [true, false]) {
        const live = liveVote(plan, optionIds, preferWinner);
        for (const votes of [
          [live, ...plan.votes],
          [...plan.votes, live],
        ]) {
          const results = resultsOf(optionIds, votes);
          expect({
            outcome: results.outcome,
            winners: results.winners.map(({ optionId }) => optionId),
            alternatives: results.alternatives.map(({ optionId }) => optionId),
          }).toEqual({ outcome: 'one', winners: [winner], alternatives: plan.alternatives });
        }
      }
    }
  });

  it('answers every option once in every vote, with at most one preferred', () => {
    for (const { optionIds, voters, winner } of everyPlan()) {
      for (const vote of planVotes(optionIds, voters, winner).votes) {
        expect(Object.keys(vote)).toEqual(optionIds);
        expect(Object.values(vote).filter((state) => state === 'preferred').length).toBeLessThan(2);
      }
    }
  });

  it('lets one voter in ten, at least one, miss the winner and each alternative, and fewer attend every other option', () => {
    for (const { optionIds, voters, winner } of everyPlan()) {
      const plan = planVotes(optionIds, voters, winner);
      const attending = voters - Math.ceil(voters / 10);
      const top = [plan.winner, ...plan.alternatives];
      for (const optionId of top) expect(attendingOn(plan, optionId)).toBe(attending);
      for (const optionId of optionIds.filter((id) => !top.includes(id))) {
        expect(attendingOn(plan, optionId)).toBeGreaterThan(0);
        expect(attendingOn(plan, optionId)).toBeLessThan(attending);
      }
    }
  });

  it.each([
    { voters: 3, missing: 1 },
    { voters: 10, missing: 1 },
    { voters: 11, missing: 2 },
    { voters: 20, missing: 2 },
    { voters: 21, missing: 3 },
    { voters: 30, missing: 3 },
  ])('has $missing of $voters voters miss each of the three', ({ voters, missing }) => {
    const plan = planVotes(options(5), voters, 'o3');
    for (const optionId of ['o2', 'o3', 'o4']) {
      expect(voters - attendingOn(plan, optionId)).toBe(missing);
    }
  });

  it('has a different voter miss each of the three', () => {
    for (const { optionIds, voters, winner } of everyPlan()) {
      const plan = planVotes(optionIds, voters, winner);
      const top = [plan.winner, ...plan.alternatives];
      for (const vote of plan.votes) {
        const missed = top.filter((optionId) => vote[optionId] === 'unavailable');
        expect(missed.length).toBeLessThan(2);
      }
    }
  });

  it('has the last voters miss the winner, the first the first alternative and the next the second', () => {
    const missing = (plan: VotePlan, optionId: string) =>
      plan.votes.flatMap((vote, voter) => (vote[optionId] === 'unavailable' ? [voter] : []));
    const six = planVotes(options(5), 6, 'o2');
    expect([missing(six, 'o2'), missing(six, 'o1'), missing(six, 'o3')]).toEqual([[5], [0], [1]]);
    const twelve = planVotes(options(5), 12, 'o2');
    expect([missing(twelve, 'o2'), missing(twelve, 'o1'), missing(twelve, 'o3')]).toEqual([
      [10, 11],
      [0, 1],
      [2, 3],
    ]);
  });

  it('gives each alternative a preferred of its own from four voters on, and fewer than the winner', () => {
    for (const { optionIds, voters, winner } of everyPlan()) {
      const plan = planVotes(optionIds, voters, winner);
      for (const alternative of plan.alternatives) {
        expect(preferredOn(plan, alternative)).toBeLessThan(preferredOn(plan, winner));
        if (voters >= 4) expect(preferredOn(plan, alternative)).toBeGreaterThan(0);
      }
    }
  });

  it.each([
    { voters: 3, preferred: [2, 1, 0] },
    { voters: 4, preferred: [2, 1, 1] },
    { voters: 5, preferred: [2, 1, 1] },
    { voters: 6, preferred: [3, 2, 1] },
    { voters: 7, preferred: [3, 2, 1] },
    { voters: 11, preferred: [5, 3, 1] },
    { voters: 30, preferred: [15, 10, 5] },
  ])('shares the preferred of $voters voters as $preferred', ({ voters, preferred }) => {
    const plan = planVotes(options(5), voters, 'o3');
    expect([plan.winner, ...plan.alternatives].map((id) => preferredOn(plan, id))).toEqual(
      preferred,
    );
    const none = plan.votes.filter((vote) => !Object.values(vote).includes('preferred'));
    expect(none).toHaveLength(voters - preferred.reduce((sum, count) => sum + count, 0));
  });

  it('gives the preferred in turn: the winner first, then each alternative, then none', () => {
    const plan = planVotes(options(4), 7, 'o2');
    const preferred = plan.votes.map(
      (vote) => Object.keys(vote).find((id) => vote[id] === 'preferred') ?? '-',
    );
    expect(preferred).toEqual(['o2', 'o2', 'o2', 'o1', 'o1', 'o3', '-']);
  });

  it.each([
    { winner: 'o3', alternatives: ['o2', 'o4'] },
    { winner: 'o1', alternatives: ['o2', 'o3'] },
    { winner: 'o5', alternatives: ['o3', 'o4'] },
    { winner: 'o2', alternatives: ['o1', 'o3'] },
    { winner: 'o4', alternatives: ['o3', 'o5'] },
  ])(
    'takes the two options nearest $winner as its alternatives, the earlier first',
    ({ winner, alternatives }) => {
      expect(planVotes(options(5), 6, winner).alternatives).toEqual(alternatives);
    },
  );

  it('has one alternative with two options and none with one', () => {
    expect(planVotes(options(2), 6, 'o2').alternatives).toEqual(['o1']);
    const alone = planVotes(options(1), 6, 'o1');
    expect(alone.alternatives).toEqual([]);
    expect(preferredOn(alone, 'o1')).toBe(3);
    expect(attendingOn(alone, 'o1')).toBe(5);
  });

  it('lets fewer attend each option further on, starting again below the top', () => {
    // Six voters, seven options: the winner o4 and its alternatives o3 and o5 are attended by five;
    // o1, o2, o6 and o7 by 4, 3, 2 and 1.
    const plan = planVotes(options(7), 6, 'o4');
    expect(options(7).map((id) => attendingOn(plan, id))).toEqual([4, 3, 5, 5, 5, 2, 1]);
    // Twelve voters: the three by ten, the others by 9, 8, 7… starting again after one.
    const many = planVotes(options(13), 12, 'o2');
    expect(options(13).map((id) => attendingOn(many, id))).toEqual([
      10, 10, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 9,
    ]);
    // With three voters the three are attended by two, and every other option by one.
    const few = planVotes(options(6), 3, 'o1');
    expect(options(6).map((id) => attendingOn(few, id))).toEqual([2, 2, 2, 1, 1, 1]);
  });

  it('starts the attendance of each other option one voter later than the one before', () => {
    const plan = planVotes(options(5), 4, 'o5');
    const attending = (id: string) =>
      plan.votes.flatMap((vote, voter) => (vote[id] === 'available' ? [voter] : []));
    // o1 by voters 0 and 1; o2 by 1... each next option starts one voter later.
    expect([attending('o1'), attending('o2')]).toEqual([[0, 1], [1]]);
  });
});
