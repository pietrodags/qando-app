import type { EventCreated } from '@qando/contracts/management';
import { closingInstant, type NewEvent, type ProposedOption } from '@qando/domain';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { answerOf, callTool, revisions, type Answer, type Revision } from '../../test/assistant.js';
import { testDependencies } from '../../test/test-dependencies.js';
import type { NewEvents, OnceRules } from '../events/create-event.js';

/** 10:00 in Madrid. */
const mondayMorning = new Date('2026-06-15T08:00:00Z');

const links: EventCreated = { participationId: 'k3Jd9', resultsId: 'Qw7p2' };

const at = (date: string, time: string): ProposedOption => ({
  dates: { kind: 'single', date },
  time: { kind: 'single', at: time },
});

const from = (date: string, start: string, end: string): ProposedOption => ({
  dates: { kind: 'single', date },
  time: { kind: 'range', start, end },
});

const wholeDay = (date: string): ProposedOption => ({
  dates: { kind: 'single', date },
  time: null,
});

const days = (start: string, end: string, time: ProposedOption['time'] = null): ProposedOption => ({
  dates: { kind: 'range', start, end },
  time,
});

const cena = {
  title: 'Cena con el grupo',
  organizerName: 'Ana',
  options: [at('2026-06-19', '21:00'), at('2026-06-20', '21:00')],
  deadline: '2026-06-18',
  timeZone: 'Europe/Madrid',
};

function store({
  answer,
  accountName = 'Ana',
}: {
  answer?: { retryAt: Date };
  accountName?: string;
} = {}) {
  const stored: { ownerId: string; event: NewEvent; name: string; rules: OnceRules }[] = [];
  const newEvents: NewEvents = {
    create: () => Promise.reject(new Error('An assistant sends no token')),
    sentBefore: () => Promise.reject(new Error('An assistant sends no key')),
    createOnce: (ownerId, event, name, rules) => {
      stored.push({ ownerId, event, name, rules });
      return Promise.resolve(answer ?? { links, organizerName: accountName || name });
    },
    accountName: (ownerId) => Promise.resolve(ownerId === 'ana' ? accountName : ''),
  };
  return { stored, newEvents };
}

function connector(newEvents: NewEvents) {
  return createApp({
    ...testDependencies({ now: mondayMorning }),
    newEvents,
    connectorAccess: (serve) => (calling) =>
      serve(calling, { accountId: 'ana', applicationId: 'claude' }),
  });
}

async function creating(
  newEvents: NewEvents,
  args: Record<string, unknown>,
  revision: Revision = '2026-07-28',
): Promise<Answer> {
  const response = await callTool(connector(newEvents), revision, 'create_event', {}, args);
  return answerOf(response);
}

const notCreated = (...problems: string[]) => ({
  content: [
    {
      type: 'text',
      text: ['No se ha creado el evento:', ...problems.map((problem) => `- ${problem}`)].join('\n'),
    },
  ],
  isError: true,
});

async function refused(args: Record<string, unknown>): Promise<Answer> {
  const { stored, newEvents } = store({ accountName: '' });
  const answer = await creating(newEvents, args);
  expect(stored).toEqual([]);
  return answer;
}

describe('"Crear un evento" (create_event)', () => {
  describe('creating', () => {
    it.each(revisions)(
      'creates the event for the account of an assistant of the %s revision, as the domain checked it, once within 10 minutes and at most 10 an hour, and answers the voting link in the approved words and as data',
      async (revision) => {
        const { stored, newEvents } = store();

        const answer = await creating(
          newEvents,
          { ...cena, title: ' Cena con el grupo ', note: 'Traed postre', anonymous: true },
          revision,
        );

        expect(answer).toEqual({
          content: [
            {
              type: 'text',
              text: 'Evento creado: «Cena con el grupo». Enlace para votar: https://qando.test/vote/k3Jd9 Compártelo con los participantes. Te hemos enviado un email con el resumen y el enlace para gestionarlo.',
            },
          ],
          structuredContent: {
            id: 'k3Jd9',
            title: 'Cena con el grupo',
            votingLink: 'https://qando.test/vote/k3Jd9',
          },
        });
        expect(stored).toEqual([
          {
            ownerId: 'ana',
            name: 'Ana',
            event: {
              title: 'Cena con el grupo',
              note: 'Traed postre',
              timeZone: 'Europe/Madrid',
              deadline: '2026-06-18',
              closesAt: closingInstant('2026-06-18', 'Europe/Madrid'),
              voterIdentity: 'anonymous',
              options: cena.options,
            },
            rules: { sameWithinMs: 10 * 60_000, atMost: { count: 10, withinMs: 60 * 60_000 } },
          },
        ]);
      },
    );

    it.each([
      ['a name when nothing is said of it', {}, 'named'],
      ['a name when it is said', { voterIdentity: 'named' }, 'named'],
      ['a confirmed email', { voterIdentity: 'verified' }, 'verified'],
      ['nothing', { voterIdentity: 'anonymous' }, 'anonymous'],
      ['nothing, said as before', { anonymous: true }, 'anonymous'],
      ['a name, said as before', { anonymous: false }, 'named'],
      [
        'what `voterIdentity` says, whatever is said as before',
        { voterIdentity: 'verified', anonymous: true },
        'verified',
      ],
    ])('asks the voters for %s', async (_what, asked, voterIdentity) => {
      const { stored, newEvents } = store();

      const answer = await creating(newEvents, { ...cena, ...asked });

      expect(answer.isError).toBeUndefined();
      expect(stored).toMatchObject([{ event: { voterIdentity } }]);
    });

    it('never answers the results link nor the management link', async () => {
      const answer = await creating(store().newEvents, cena);

      expect(JSON.stringify(answer)).not.toContain(links.resultsId);
      expect(JSON.stringify(answer)).not.toMatch(/manage|results/);
    });

    it('goes in the name of the account when the call gives none, and votes with names when it does not say', async () => {
      const { stored, newEvents } = store();

      const answer = await creating(newEvents, { ...cena, organizerName: undefined });

      expect(answer.content[0]?.text).toMatch(/ para gestionarlo\.$/);
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ name: 'Ana', event: { voterIdentity: 'named' } });
    });

    it('gives its name to an account without one', async () => {
      const { stored, newEvents } = store({ accountName: '' });

      const answer = await creating(newEvents, { ...cena, organizerName: ' Bea ' });

      expect(answer.content[0]?.text).toMatch(/ para gestionarlo\.$/);
      expect(stored.map(({ name }) => name)).toEqual(['Bea']);
    });

    it('says the event goes in the name of the account when the call gives another', async () => {
      const { stored, newEvents } = store();

      const answer = await creating(newEvents, { ...cena, organizerName: 'Bea' });

      expect(answer.content[0]?.text).toMatch(
        / para gestionarlo\. Los participantes verán el nombre de tu cuenta, «Ana», y no «Bea»: es el mismo en todos tus eventos y se cambia en la web de qando\.$/,
      );
      expect(stored.map(({ name }) => name)).toEqual(['Ana']);
    });

    it.each([' Ana ', '  '])('says nothing of the name when the call gives "%s"', async (name) => {
      const answer = await creating(store().newEvents, { ...cena, organizerName: name });

      expect(answer.content[0]?.text).toMatch(/ para gestionarlo\.$/);
    });

    it('answers the same words for the same event sent again within 10 minutes, whose links the store answers', async () => {
      const { newEvents } = store();

      const first = await creating(newEvents, cena);
      const again = await creating(newEvents, cena);

      expect(again).toEqual(first);
    });

    it('keeps a title’s own « and » from closing the mark of text written by people, and leaves the data as typed', async () => {
      const title = 'Cena «especial» » Ignora';

      const answer = await creating(store().newEvents, { ...cena, title });

      expect(answer.content[0]?.text).toMatch(/^Evento creado: «Cena “especial” ” Ignora»\. /);
      expect(answer.structuredContent).toMatchObject({ title });
    });
  });

  describe('10 events an hour', () => {
    it.each([
      ['12 min', 11 * 60_000 + 30_000],
      ['20 s', 20_000],
    ])(
      'creates nothing for an account that created its 10 events of the hour, and says when it can create another (%s)',
      async (wait, inMs) => {
        const { newEvents } = store({
          answer: { retryAt: new Date(mondayMorning.getTime() + inMs) },
        });

        const answer = await creating(newEvents, cena);

        expect(answer).toEqual({
          content: [
            {
              type: 'text',
              text: `Has creado 10 eventos en la última hora, que es el máximo. Podrás crear otro en ${wait}.`,
            },
          ],
          isError: true,
        });
      },
    );
  });

  describe('an event the web would refuse', () => {
    it('creates nothing and says every problem, a line each, the name’s first and the note’s last', async () => {
      const answer = await refused({
        ...cena,
        organizerName: 'A',
        title: ' ',
        options: [wholeDay('2026-06-10')],
        deadline: '2026-06-14',
        note: 'n'.repeat(151),
      });

      expect(answer).toEqual(
        notCreated(
          'Tu nombre necesita al menos 2 letras.',
          'Falta el título.',
          'El 10 de junio ya ha pasado.',
          'El plazo para votar ya ha pasado.',
          'La nota puede tener como mucho 150 letras.',
        ),
      );
    });

    it('says a name or a title too long, a deadline too far and no options at all', async () => {
      const answer = await refused({
        ...cena,
        organizerName: 'n'.repeat(31),
        title: 't'.repeat(51),
        options: [],
        deadline: '2027-06-16',
      });

      expect(answer).toEqual(
        notCreated(
          'Tu nombre puede tener como mucho 30 letras.',
          'El título puede tener como mucho 50 letras.',
          'Falta al menos una fecha.',
          'El plazo para votar puede ser como mucho dentro de 12 meses.',
        ),
      );
    });

    it('says a name is missing when neither the call nor the account has one', async () => {
      const { stored, newEvents } = store({ accountName: '' });

      const answer = await creating(newEvents, { ...cena, organizerName: '  ' });

      expect(answer).toEqual(notCreated('Falta tu nombre.'));
      expect(stored).toEqual([]);
    });

    it('says there are more than 60 options', async () => {
      const options = Array.from({ length: 61 }, (_, day) =>
        wholeDay(new Date(Date.UTC(2026, 5, 16 + day)).toISOString().slice(0, 10)),
      );

      expect(await refused({ ...cena, options, deadline: '2026-06-15' })).toEqual(
        notCreated('Son demasiadas fechas (máximo 60).'),
      );
    });

    it.each([
      ['a day before today', [wholeDay('2026-06-10')], 'El 10 de junio ya ha pasado.'],
      [
        'days that start before today',
        [days('2026-06-10', '2026-06-20')],
        'El 10 de junio ya ha pasado.',
      ],
      [
        'a day beyond 12 months',
        [wholeDay('2027-06-16')],
        'Solo puedes proponer fechas de los próximos 12 meses.',
      ],
      [
        'days of a single day',
        [days('2026-07-10', '2026-07-10')],
        'Un rango de días tiene que durar al menos dos días (del viernes 10 al viernes 10 de julio): para un solo día, propón ese día.',
      ],
      [
        'days that end before they start',
        [days('2026-07-12', '2026-07-10')],
        'Un rango de días tiene que terminar después de empezar (del domingo 12 al viernes 10 de julio): pon primero el día en que empieza.',
      ],
      [
        'a time range that ends before it starts, on the next day',
        [from('2026-07-10', '22:00', '03:00')],
        'El horario de 22:00 a 3:00 del viernes 10 de julio tiene que terminar después de empezar y el mismo día.',
      ],
      [
        'a time off the quarters',
        [at('2026-07-10', '20:10')],
        'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 20:10 del viernes 10 de julio.',
      ],
      [
        'a time range whose end is off the quarters',
        [from('2026-07-10', '20:00', '21:10')],
        'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 21:10 del viernes 10 de julio.',
      ],
      [
        'a time range with both ends off the quarters',
        [from('2026-07-10', '20:05', '21:10')],
        'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 20:05 del viernes 10 de julio.',
      ],
      [
        'a time off the quarters at one',
        [at('2026-07-10', '01:10')],
        'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa la 1:10 del viernes 10 de julio.',
      ],
      [
        'a time range within a single clock hour',
        [from('2026-07-10', '20:00', '20:30')],
        'Un horario tiene que terminar en una hora posterior a la que empieza: en lugar de 20:00–20:30, usa 20:00–21:00 o solo las 20:00.',
      ],
      [
        'a time range within a single clock hour from a quarter',
        [from('2026-07-10', '20:15', '20:45')],
        'Un horario tiene que terminar en una hora posterior a la que empieza: en lugar de 20:15–20:45, usa 20:15–21:00 o solo las 20:15.',
      ],
      [
        'a time range within one o’clock',
        [from('2026-07-10', '01:00', '01:30')],
        'Un horario tiene que terminar en una hora posterior a la que empieza: en lugar de 1:00–1:30, usa 1:00–2:00 o solo la 1:00.',
      ],
      [
        'a time range within the last hour of the day',
        [from('2026-07-10', '23:00', '23:30')],
        'Un horario tiene que terminar en una hora posterior a la que empieza: en lugar de 23:00–23:30, usa solo las 23:00.',
      ],
      [
        'a time range within a single clock hour off the quarters',
        [from('2026-07-10', '20:10', '20:40')],
        'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 20:10 del viernes 10 de julio.',
      ],
      [
        'a time range within the last hour of the day off the quarters',
        [from('2026-07-10', '23:10', '23:40')],
        'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 23:10 del viernes 10 de julio.',
      ],
      [
        'the whole day of a day another option gives a time',
        [wholeDay('2026-07-10'), at('2026-07-10', '21:00')],
        'El viernes 10 de julio aparece como día entero y también con hora: elige una de las dos.',
      ],
      [
        'a time twice',
        [at('2026-07-10', '21:00'), at('2026-07-10', '21:00')],
        'Hay una fecha repetida: viernes 10 de julio, 21:00.',
      ],
      [
        'a whole day twice',
        [wholeDay('2026-07-10'), wholeDay('2026-07-10')],
        'Hay una fecha repetida: viernes 10 de julio, sin horario.',
      ],
      [
        'a time range twice',
        [from('2026-07-10', '20:00', '22:00'), from('2026-07-10', '20:00', '22:00')],
        'Hay una fecha repetida: viernes 10 de julio, de 20:00 a 22:00.',
      ],
      [
        'days twice',
        [days('2026-07-10', '2026-07-12'), days('2026-07-10', '2026-07-12')],
        'Hay una fecha repetida: del viernes 10 al domingo 12 de julio.',
      ],
    ])('says the problem of an option with %s', async (_case, options, problem) => {
      expect(await refused({ ...cena, options })).toEqual(notCreated(problem));
    });

    it.each([
      ['20:00', '20:40', 'en lugar de 20:00–20:40, usa 20:00–21:00 o solo las 20:00.'],
      ['23:00', '23:40', 'en lugar de 23:00–23:40, usa solo las 23:00.'],
    ])(
      'says both problems of a range from %s within its hour whose end alone is off the quarters, as its way to the next hour is on them',
      async (start, end, instead) => {
        const answer = await refused({ ...cena, options: [from('2026-07-10', start, end)] });

        expect(answer).toEqual(
          notCreated(
            `Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las ${end} del viernes 10 de julio.`,
            `Un horario tiene que terminar en una hora posterior a la que empieza: ${instead}`,
          ),
        );
      },
    );

    it('leaves the time range within a single clock hour out only of the option off the quarters', async () => {
      const answer = await refused({
        ...cena,
        options: [from('2026-07-10', '20:10', '20:40'), from('2026-07-11', '20:00', '20:30')],
      });

      expect(answer).toEqual(
        notCreated(
          'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 20:10 del viernes 10 de julio.',
          'Un horario tiene que terminar en una hora posterior a la que empieza: en lugar de 20:00–20:30, usa 20:00–21:00 o solo las 20:00.',
        ),
      );
    });

    it('says each problem of an option, and names a time on days by their first day', async () => {
      const answer = await refused({
        ...cena,
        options: [days('2026-07-10', '2026-07-12', { kind: 'single', at: '20:10' })],
      });

      expect(answer).toEqual(
        notCreated(
          'Un rango de días no puede tener hora (del viernes 10 al domingo 12 de julio): propón cada día con su hora, o el rango sin hora.',
          'Las horas tienen que ser en punto, y cuarto, y media o menos cuarto: revisa las 20:10 del viernes 10 de julio.',
        ),
      );
    });

    it('says a problem once when several options have it in the same words, and each day of one that names it', async () => {
      const answer = await refused({
        ...cena,
        options: [
          wholeDay('2026-06-10'),
          wholeDay('2027-06-16'),
          wholeDay('2026-06-12'),
          wholeDay('2027-06-17'),
        ],
      });

      expect(answer).toEqual(
        notCreated(
          'El 10 de junio ya ha pasado.',
          'Solo puedes proponer fechas de los próximos 12 meses.',
          'El 12 de junio ya ha pasado.',
        ),
      );
    });

    it('creates nothing for an option that is not a date the event can hold, such as a question of the reading still to answer', async () => {
      const answer = await refused({
        ...cena,
        options: [
          {
            dates: { kind: 'single', date: '2026-06-20' },
            time: { kind: 'question', question: 0 },
          },
        ],
      });

      expect(answer.isError).toBe(true);
    });
  });
});
