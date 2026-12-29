import type { VoteState } from '@qando/domain';

/** By option ID. */
export type Answers = Readonly<Record<string, VoteState>>;

export function allAvailable(optionIds: readonly string[]): Answers {
  return Object.fromEntries(optionIds.map((id) => [id, 'available' as const]));
}

/**
 * The stored answers on the event's options as they are now: an option added since is available,
 * and one the event no longer has is left out.
 */
export function resumed(
  optionIds: readonly string[],
  stored: Readonly<Record<string, VoteState>>,
): Answers {
  return Object.fromEntries(optionIds.map((id) => [id, stored[id] ?? 'available']));
}

/** For two votes of one event: each answers every option. */
export function sameAnswers(one: Answers, other: Answers): boolean {
  return Object.entries(one).every(([id, state]) => other[id] === state);
}

/** Available ↔ unavailable; a preferred option goes back to available. */
export function toggled(answers: Answers, optionId: string): Answers {
  return {
    ...answers,
    [optionId]: answers[optionId] === 'available' ? 'unavailable' : 'available',
  };
}

/**
 * At most one option is preferred: the one before goes back to available. The preferred option
 * itself goes back to available.
 */
export function withPreferred(answers: Answers, optionId: string): Answers {
  if (answers[optionId] === 'preferred') return { ...answers, [optionId]: 'available' };
  const demoted = Object.entries(answers).map(([id, state]) => [
    id,
    state === 'preferred' ? 'available' : state,
  ]);
  return { ...Object.fromEntries(demoted), [optionId]: 'preferred' } as Answers;
}

/** The one answer a day of an event with times shows for all of its options. */
export function dayState(
  answers: Answers,
  optionIds: readonly string[],
): Exclude<VoteState, 'preferred'> {
  return optionIds.every((id) => answers[id] === 'unavailable') ? 'unavailable' : 'available';
}

/** Every option of the day unavailable; all of them available again when every one already was. */
export function dayToggled(answers: Answers, optionIds: readonly string[]): Answers {
  const state = dayState(answers, optionIds) === 'unavailable' ? 'available' : 'unavailable';
  return { ...answers, ...Object.fromEntries(optionIds.map((id) => [id, state])) };
}
