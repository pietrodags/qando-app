import type { ManagedEvent } from '@qando/contracts/management';
import type { Option } from '@qando/contracts/public-events';
import { sameOption, type VoteProblem, type VoteState } from '@qando/domain';
import { z } from 'zod';
import { castOrganizerVote } from '../management/cast-organizer-vote.js';
import type { ManagedEvents } from '../management/managed-events.js';
import { refusalOf, undecidedEvent } from './account-event.js';
import { answersOf, answersSaid, answersSchema, type Answers } from './organizer-vote.js';
import { texts } from './texts.js';
import type { Caller, Refused, Said, Tool } from './tool.js';

const described = texts.tools.castVote.input;

const askedSchema = z.object({
  id: z.string().min(1).meta({ description: described.id }),
  votes: answersSchema.min(1).meta({ description: described.votes }),
});

const castSchema = z.object({ id: z.string(), votes: answersSchema, deadline: z.string() });

type Asked = z.infer<typeof askedSchema>;
type Cast = z.infer<typeof castSchema>;

/** In one call, without a code: the vote can be changed while voting is open. */
export function castVoteTool(managedEvents: ManagedEvents, now: () => Date): Tool<Asked, Cast> {
  async function answer(caller: Caller, asked: Asked): Promise<Said<Cast> | Refused> {
    const { accountId } = caller;
    const { id } = asked;
    const event = await undecidedEvent(managedEvents, accountId, id, now);
    if ('refused' in event) return event;
    const say = texts.vote;
    if (event.state === 'closed') return { refused: say.closed(event.title) };
    const read = statesByOption(event, asked.votes);
    if ('refused' in read) return read;
    const { states } = read;
    const cast = await castOrganizerVote(managedEvents, id, { accountId }, { votes: states }, now);
    switch (cast.status) {
      case 'found': {
        const { title, state, deadline } = cast.event;
        const votes = answersOf(event.options, states);
        return {
          text: [
            event.organizerVote === null ? say.sent(title) : say.changed(title),
            ...answersSaid(votes),
            ...(state === 'open' ? [say.until(deadline)] : []),
          ].join('\n'),
          data: { id, votes, deadline },
        };
      }
      case 'vote-refused':
        return { refused: say.notSent(problemsSaid(cast.problems, event.options, states)) };
      // Changed since it was read: answered from the event as it is now.
      case 'already-confirmed':
      case 'voting-closed':
      case 'options-changed':
        return answer(caller, asked);
      default:
        return refusalOf(cast);
    }
  }

  return {
    name: 'cast_vote',
    title: texts.tools.castVote.title,
    description: texts.tools.castVote.description,
    effect: 'changes',
    input: askedSchema,
    data: castSchema,
    answer,
  };
}

/** Each option left out is a problem of its own, and one sentence says them all. */
function problemsSaid(
  problems: readonly VoteProblem[],
  options: readonly Option[],
  states: Readonly<Record<string, VoteState>>,
): string[] {
  const said = problems.map(({ code }) => {
    switch (code) {
      case 'OPTION_MISSING':
        return texts.vote.missing(options.filter(({ id }) => states[id] === undefined));
      case 'SEVERAL_PREFERRED':
        return texts.vote.severalPreferred;
      default:
        // The limits of an account's name are a voter's.
        throw new Error(`An organizer has a name that cannot vote: ${code}`);
    }
  });
  return [...new Set(said)];
}

function statesByOption(
  { title, options }: ManagedEvent,
  answers: Answers,
): { readonly states: Readonly<Record<string, VoteState>> } | Refused {
  const states = new Map<string, VoteState>();
  for (const { option, state } of answers) {
    const offered = options.find((it) => sameOption(it, option));
    if (!offered) return { refused: texts.confirm.notAnOption(title) };
    if ((states.get(offered.id) ?? state) !== state) {
      return { refused: texts.vote.notSent([texts.vote.twoAnswers(offered)]) };
    }
    states.set(offered.id, state);
  }
  return { states: Object.fromEntries(states) };
}
