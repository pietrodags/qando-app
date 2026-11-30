// Every word the tool prints, in Spanish, the language of the demonstrations: another language
// is another module like this one. The words of the votes are the voting page's own.

import type { Option } from '@qando/contracts';
import type { VoteState } from '@qando/domain';

const stateWords: Readonly<Record<VoteState, string>> = {
  available: 'disponible',
  preferred: 'preferido',
  unavailable: 'no puedo',
};

const dayFormat = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** A calendar date as `sáb 19 dic`. */
function dayLabel(date: string): string {
  return dayFormat
    .formatToParts(new Date(`${date}T00:00:00Z`))
    .filter(({ type }) => type !== 'literal')
    .map(({ value }) => value)
    .join(' ');
}

/** An option as the event lists it: `sáb 19 dic`, `lun 21 dic 21:00`, `mié 30 dic – sáb 2 ene`. */
export function optionLabel({ dates, time }: Option): string {
  const days =
    dates.kind === 'single'
      ? dayLabel(dates.date)
      : `${dayLabel(dates.start)} – ${dayLabel(dates.end)}`;
  if (time === null) return days;
  return `${days} ${time.kind === 'single' ? time.at : `${time.start}–${time.end}`}`;
}

/** `1`, `1 y 2`, `1, 2 y 3`. */
const list = (items: readonly string[]) => new Intl.ListFormat('es-ES').format(items);

function countOf(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** An option of the list by its place, as the result names it: `2 (dom 20 dic)`. */
interface Placed {
  readonly place: number;
  readonly label: string;
}

const named = ({ place, label }: Placed) => `${String(place)} (${label})`;

export const texts = {
  usage:
    'Uso: npm run demo:votes -- <enlace de votación> [--names "Lucía, Marcos, …"] [--people N] [--gana N]',
  missingLink: 'Falta el enlace de votación.',
  notAVotingLink: (link: string) => `«${link}» no es un enlace de votación (…/vote/<id>).`,
  extraArgument: (argument: string) => `Sobra «${argument}»: solo va un enlace.`,
  unknownOption: (option: string) => `No conozco la opción «${option}».`,
  missingValue: (option: string) => `«${option}» lleva un valor detrás.`,
  bothCounts: 'Usa --names o --people, no los dos.',
  invalidName: (name: string) => `Cada nombre lleva de 2 a 30 caracteres: «${name}».`,
  nameCount: (count: number) => `Hacen falta de 3 a 30 nombres; hay ${String(count)}.`,
  repeatedName: (name: string) => `«${name}» está repetido.`,
  invalidPeople: (value: string) => `--people es un número de 3 a 30: «${value}».`,
  invalidWinner: (value: string, options: number) =>
    `--gana es un número de 1 a ${String(options)}, el lugar de la opción que gana: «${value}».`,

  notFound: 'No hay ningún evento con este enlace.',
  cancelled: (title: string) => `«${title}» está cancelado: no se envía nada.`,
  unreadEvent: (status: number) => `qando ha respondido ${String(status)} al leer el evento.`,
  unreachable: (origin: string, reason: string) =>
    `No se ha podido llegar a ${origin} (${reason}).`,
  noOptions: (title: string) => `«${title}» no tiene opciones: no se envía nada.`,
  closed: (title: string) => `La votación de «${title}» está cerrada: no se envía nada.`,
  confirmed: (title: string) => `«${title}» ya tiene la fecha confirmada: no se envía nada.`,

  header: (title: string, organizer: string, options: number, voters: number) =>
    `«${title}», de «${organizer}»: ${countOf(options, 'opción', 'opciones')}, votan ${String(voters)} personas.`,
  anonymous: 'El evento es anónimo: no se envían nombres.',
  optionLine: (place: number, label: string, role: 'winner' | 'alternative' | 'other') =>
    `  ${String(place)}. ${label}${{ winner: '  ← gana', alternative: '  ← alternativa', other: '' }[role]}`,
  fewOptions: (options: number) =>
    options === 1
      ? 'Con 1 opción no hay alternativas.'
      : 'Con 2 opciones solo hay una alternativa.',
  person: (place: number) => `Persona ${String(place)}`,
  voteLine: (voter: string, states: readonly VoteState[]) =>
    `  ✓ ${voter}  ${states.map((state, index) => `${String(index + 1)} ${stateWords[state]}`).join(' · ')}`,

  waiting: (seconds: number) => `  Demasiadas peticiones seguidas: espero ${String(seconds)} s…`,
  noAnswer: (seconds: number) =>
    `  No sé si el voto ha llegado: espero ${String(seconds)} s y lo envío otra vez (no se guarda dos veces)…`,
  tooManyRequests: 'qando no acepta más peticiones por ahora.',
  votingClosed: 'La votación se ha cerrado mientras se votaba.',
  optionsChanged: 'Las opciones del evento han cambiado mientras se votaba.',
  rejected: (voter: string, status: number) =>
    `qando ha rechazado el voto de «${voter}» (${String(status)}).`,
  answered: (status: number) => `qando ha respondido ${String(status)}.`,
  /** Why the run stopped, and how many votes it sent; `maybe`, a voter whose vote may be stored. */
  stopped: (reason: string, sent: number, total: number, maybe: string | undefined) =>
    `${reason} Enviados ${String(sent)} de ${String(total)} votos${maybe === undefined ? '' : `, y quizá también el de «${maybe}»`}: el resultado ya no será el previsto, mejor en otro evento.`,

  /**
   * The result of `sent` votes; `notAttending` of them cannot attend the winner, and as many each
   * alternative.
   */
  outcome: (
    sent: number,
    winner: Placed & { readonly preferred: number },
    alternatives: readonly (Placed & { readonly preferred: number })[],
    notAttending: number,
  ) => {
    const others =
      alternatives.length === 0
        ? 'sin alternativas'
        : `${alternatives.length === 1 ? 'alternativa' : 'alternativas'}: ${list(
            alternatives.map((option) => `${named(option)} con ${String(option.preferred)}`),
          )}`;
    const missing = `${notAttending === 1 ? 'no asiste' : 'no asisten'} ${String(notAttending)} de ${String(sent)}${alternatives.length === 0 ? '' : ' en cada una'}`;
    return `Enviados ${String(sent)} votos. Resultado: gana ${named(winner)} con ${String(winner.preferred)} «preferido»; ${others}; ${missing}. Se da por hecho que el evento no tenía otros votos.`;
  },
  liveVote: (top: readonly number[], others: boolean, winner: number) => [
    'Para votar en directo sin cambiar el resultado, antes o después:',
    `  · disponible o preferido en ${list(top.map(String))}${others ? '; no puedo en las demás' : ''};`,
    `  · preferido solo en ${String(winner)}, o en ninguna.`,
  ],
};
