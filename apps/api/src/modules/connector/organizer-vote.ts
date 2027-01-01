import { proposedOptionSchema } from '@qando/contracts/management';
import { voteStateSchema, type Option } from '@qando/contracts/public-events';
import type { VoteState } from '@qando/domain';
import { z } from 'zod';
import { texts } from './texts.js';

/** One shape for the vote an assistant reads and the one it sends, by date: never by option ID. */
export const answersSchema = z.array(
  z.object({ option: z.object(proposedOptionSchema.shape), state: voteStateSchema }),
);

export type Answers = z.infer<typeof answersSchema>;

export const answersOf = (
  options: readonly Option[],
  states: Readonly<Record<string, VoteState>>,
): Answers =>
  options.flatMap(({ id, dates, time }) => {
    const state = states[id];
    return state === undefined ? [] : [{ option: { dates, time }, state }];
  });

export const answersSaid = (answers: Answers): string[] =>
  answers.map(({ option, state }) => texts.vote.answer(option.dates, option.time, state));
