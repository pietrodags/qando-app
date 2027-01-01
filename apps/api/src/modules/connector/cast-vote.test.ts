import type { Option } from '@qando/contracts/public-events';
import type { VoteState } from '@qando/domain';
import { describe, expect, it } from 'vitest';
import { revisions, type Answer } from '../../test/assistant.js';
import {
  anas,
  calling,
  cancelledMeanwhile,
  cena,
  confirmedMeanwhile,
  connector,
  july10,
  july6,
  lines,
  managementPageOf,
  notDone,
  type App,
} from '../../test/connector-events.js';
import { movingClock } from '../../test/moving-clock.js';
import type { EventChange, ManagedEvents } from '../management/managed-events.js';

type Said = Pick<Option, 'dates' | 'time'>;

const dated = ({ dates, time }: Said): Said => ({ dates, time });

const answering = (option: Said, state: VoteState) => ({ option: dated(option), state });

const voting = (
  app: App,
  votes: readonly { option: Said; state: string }[],
  id = 'k3Jd9',
): Promise<Answer> => calling(app, 'cast_vote', { id, votes });

const whatSuitsAna = [answering(july6, 'unavailable'), answering(july10, 'preferred')];

async function votedOn(app: App): Promise<{ voters: unknown; organizerVote: unknown }> {
  const { voters, organizerVote } = (await managementPageOf(app)).body;
  return { voters, organizerVote };
}

const nothingStored = { voters: 2, organizerVote: null };

/** 10:00 in Madrid, the day after voting closed at the end of 1 July. */
const afterDeadline = new Date('2026-07-02T08:00:00Z');

const closed = notDone(
  'La votación de «Cena de verano» está cerrada: ya no se puede votar ni cambiar el voto. Si cambias de idea, puedes reabrirla eligiendo un plazo nuevo.',
);

const confirmed = notDone(
  'La fecha de «Cena de verano» ya está confirmada: viernes 10 de julio, sin horario. La confirmación es definitiva.',
);

/** Once: when the options are replaced, the tool reads the event and votes again. */
const meanwhile =
  (
    happens: (change: EventChange, organizer: Parameters<EventChange['lock']>[0]) => Promise<void>,
  ) =>
  (managedEvents: ManagedEvents): ManagedEvents => {
    let happened = false;
    return {
      ...managedEvents,
      change: (work) =>
        managedEvents.change((change) =>
          work({
            ...change,
            lock: async (organizer) => {
              if (!happened) await happens(change, organizer);
              happened = true;
              return change.lock(organizer);
            },
          }),
        ),
    };
  };

describe('"Votar" (cast_vote)', () => {
  it.each(revisions)(
    'stores the organizer’s own vote in one call, as the management page does, and says it to an assistant of the %s revision',
    async (revision) => {
      const app = connector();

      const answer = await calling(
        app,
        'cast_vote',
        { id: 'k3Jd9', votes: whatSuitsAna },
        { revision },
      );

      expect(answer).toEqual({
        content: [
          {
            type: 'text',
            text: [
              'Tu voto en «Cena de verano» queda registrado:',
              '- lunes 6 de julio, sin horario: No puedo',
              '- viernes 10 de julio, sin horario: Preferido',
              'Puedes cambiarlo hasta el 1 de julio de 2026.',
            ].join('\n'),
          },
        ],
        structuredContent: { id: 'k3Jd9', votes: whatSuitsAna, deadline: '2026-07-01' },
      });
      expect(await votedOn(app)).toEqual({
        voters: 3,
        organizerVote: { [july6.id]: 'unavailable', [july10.id]: 'preferred' },
      });
    },
  );

  it('changes the vote the organizer has, says so, and counts it once', async () => {
    const app = connector();
    await voting(app, whatSuitsAna);

    const answer = await voting(app, [
      answering(july6, 'available'),
      answering(july10, 'unavailable'),
    ]);

    expect(lines(answer)).toEqual([
      'Tu voto en «Cena de verano» queda cambiado:',
      '- lunes 6 de julio, sin horario: Disponible',
      '- viernes 10 de julio, sin horario: No puedo',
      'Puedes cambiarlo hasta el 1 de julio de 2026.',
    ]);
    expect(await votedOn(app)).toEqual({
      voters: 3,
      organizerVote: { [july6.id]: 'available', [july10.id]: 'unavailable' },
    });
  });

  it('takes the answers in any order, and says them in the order of the options', async () => {
    const answer = await voting(connector(), whatSuitsAna.toReversed());

    expect(lines(answer).slice(1, 3)).toEqual([
      '- lunes 6 de julio, sin horario: No puedo',
      '- viernes 10 de julio, sin horario: Preferido',
    ]);
    expect(answer.structuredContent).toMatchObject({ votes: whatSuitsAna });
  });

  it('takes an option as "Ver un evento" gives it, with its identifier', async () => {
    const answer = await voting(connector(), [
      { option: july6, state: 'available' },
      { option: july10, state: 'available' },
    ]);

    expect(answer.isError).toBeUndefined();
  });

  it('tells apart the options of one day by their time', async () => {
    const at = (time: string, id: string): Option => ({
      ...july10,
      id,
      time: { kind: 'single', at: time },
    });
    const early = at('20:00', '00000000-0000-4000-8000-000000002000');
    const late = at('22:00', '00000000-0000-4000-8000-000000002200');
    const app = connector({ events: anas({ options: [early, late], votes: [] }) });

    const answer = await voting(app, [answering(late, 'preferred'), answering(early, 'available')]);

    expect(lines(answer).slice(1, 3)).toEqual([
      '- viernes 10 de julio, 20:00: Disponible',
      '- viernes 10 de julio, 22:00: Preferido',
    ]);
  });

  it('keeps a title’s own « and » from closing the mark of text written by people', async () => {
    const app = connector({ events: anas({ title: 'Cena «sorpresa»' }) });

    expect(lines(await voting(app, whatSuitsAna))[0]).toBe(
      'Tu voto en «Cena “sorpresa”» queda registrado:',
    );
  });

  describe('a vote that cannot be sent', () => {
    const range: Option = {
      id: '00000000-0000-4000-8000-000000000720',
      dates: { kind: 'range', start: '2026-07-20', end: '2026-07-22' },
      time: null,
    };

    it.each([
      [
        'one option left out',
        [answering(july10, 'preferred'), answering(range, 'available')],
        'No se ha enviado tu voto: falta tu respuesta para el lunes 6 de julio, sin horario.',
      ],
      [
        'several left out, one of them a range of days',
        [answering(july10, 'preferred')],
        'No se ha enviado tu voto: falta tu respuesta para el lunes 6 de julio, sin horario y los días del lunes 20 al miércoles 22 de julio.',
      ],
      [
        'two preferred dates',
        [
          answering(july6, 'preferred'),
          answering(july10, 'preferred'),
          answering(range, 'available'),
        ],
        'No se ha enviado tu voto: solo puede haber una fecha preferida.',
      ],
      [
        'one left out and two preferred',
        [answering(july6, 'preferred'), answering(july10, 'preferred')],
        'No se ha enviado tu voto: falta tu respuesta para los días del lunes 20 al miércoles 22 de julio; solo puede haber una fecha preferida.',
      ],
      [
        'two different answers for one option',
        [
          answering(july6, 'available'),
          answering(july10, 'available'),
          answering(range, 'available'),
          answering(july6, 'unavailable'),
        ],
        'No se ha enviado tu voto: hay dos respuestas distintas para el lunes 6 de julio, sin horario.',
      ],
      [
        'a date that is not one of its options',
        [
          answering({ dates: { kind: 'single', date: '2026-07-07' }, time: null }, 'available'),
          answering(july10, 'available'),
        ],
        'Esa fecha no está entre las opciones de «Cena de verano».',
      ],
    ])('refuses %s in words, and stores nothing', async (_case, votes, said) => {
      const app = connector({ events: anas({ options: [july6, july10, range] }) });

      expect(await voting(app, votes)).toEqual(notDone(said));
      expect(await votedOn(app)).toEqual(nothingStored);
    });

    it('takes an answer given twice alike as one', async () => {
      const answer = await voting(connector(), [...whatSuitsAna, answering(july6, 'unavailable')]);

      expect(answer.structuredContent).toMatchObject({ votes: whatSuitsAna });
    });

    it('is answered by the protocol when an answer is none of the three', async () => {
      const app = connector();

      const answer = await voting(app, [
        { option: july6, state: 'maybe' },
        { option: july10, state: 'available' },
      ]);

      expect(answer.isError).toBe(true);
      expect(await votedOn(app)).toEqual(nothingStored);
    });

    it('is answered by the protocol when it has no answer at all', async () => {
      const app = connector();

      const answer = await voting(app, []);

      expect(answer.isError).toBe(true);
      expect(lines(answer)[0]).toContain('Input validation error');
      expect(await votedOn(app)).toEqual(nothingStored);
    });

    it('is a failure of the server, logged as one, when the account’s name is none a vote can carry', async () => {
      const app = connector({
        around: (managedEvents) => ({
          ...managedEvents,
          change: (work) =>
            managedEvents.change((change) =>
              work({
                ...change,
                lock: async (organizer) => {
                  const event = await change.lock(organizer);
                  return event && { ...event, organizerName: 'A' };
                },
              }),
            ),
        }),
      });

      const answer = await voting(app, whatSuitsAna);

      expect(answer.isError).toBe(true);
      expect(lines(answer)[0]).toContain('Unexpected request failure');
    });
  });

  describe('an event where nobody can vote any more', () => {
    it('refuses once its deadline has passed, says how to reopen voting, and stores nothing', async () => {
      const app = connector({ clock: movingClock(afterDeadline) });

      expect(await voting(app, whatSuitsAna)).toEqual(closed);
      expect(await votedOn(app)).toEqual(nothingStored);
    });

    it('refuses once its date is confirmed, with that date', async () => {
      const app = connector({ events: anas({ state: 'confirmed', confirmedOption: july10 }) });

      expect(await voting(app, whatSuitsAna)).toEqual(confirmed);
    });

    it.each([
      ['another organizer’s event', 'Bp4Lk', 'No hay ningún evento tuyo con ese identificador.'],
      ['an event that does not exist', 'nope1', 'No hay ningún evento tuyo con ese identificador.'],
      ['a cancelled event', 'Xc7Tt', 'El evento «Cumpleaños» ha sido cancelado.'],
    ])('refuses %s in words', async (_case, id, said) => {
      expect(await voting(connector(), whatSuitsAna, id)).toEqual(notDone(said));
    });
  });

  describe('an event that changes while the vote is on its way', () => {
    it('answers with the date confirmed meanwhile', async () => {
      expect(await voting(connector({ around: confirmedMeanwhile }), whatSuitsAna)).toEqual(
        confirmed,
      );
    });

    it('answers that voting was closed meanwhile', async () => {
      const closing = meanwhile((change, organizer) =>
        change.setClosing(organizer, {
          state: 'closed',
          closesAt: new Date('2026-06-15T08:00:00Z'),
          deadline: '2026-06-15',
        }),
      );

      expect(await voting(connector({ around: closing }), whatSuitsAna)).toEqual(closed);
    });

    it('says the vote stored, and not that it can be changed, when voting is closed right after', async () => {
      const app = connector({
        around: (managedEvents) => ({
          ...managedEvents,
          change: async (work) => {
            let voter: Parameters<EventChange['lock']>[0] | undefined;
            const done = await managedEvents.change((change) =>
              work({
                ...change,
                lock: (organizer) => {
                  voter = organizer;
                  return change.lock(organizer);
                },
              }),
            );
            await managedEvents.change((change) =>
              change.setClosing(voter!, {
                state: 'closed',
                closesAt: new Date('2026-06-15T08:00:00Z'),
                deadline: '2026-06-15',
              }),
            );
            return done;
          },
        }),
      });

      expect(lines(await voting(app, whatSuitsAna))).toEqual([
        'Tu voto en «Cena de verano» queda registrado:',
        '- lunes 6 de julio, sin horario: No puedo',
        '- viernes 10 de julio, sin horario: Preferido',
      ]);
    });

    it('answers that the event was cancelled meanwhile', async () => {
      expect(await voting(connector({ around: cancelledMeanwhile }), whatSuitsAna)).toEqual(
        notDone('El evento «Cena de verano» ha sido cancelado.'),
      );
    });

    it('answers the options as they are now when they were replaced meanwhile', async () => {
      const replacing = meanwhile((change, organizer) =>
        change.replaceOptions(organizer, [dated(july6)]),
      );

      expect(await voting(connector({ around: replacing }), whatSuitsAna)).toEqual(
        notDone('Esa fecha no está entre las opciones de «Cena de verano».'),
      );
    });

    it('votes all the same when the options that replaced them are the ones answered', async () => {
      const replacing = meanwhile((change, organizer) =>
        change.replaceOptions(organizer, cena.options.map(dated)),
      );
      const app = connector({ around: replacing });

      expect(lines(await voting(app, whatSuitsAna))[0]).toBe(
        'Tu voto en «Cena de verano» queda registrado:',
      );
      expect((await votedOn(app)).voters).toBe(1);
    });
  });
});
