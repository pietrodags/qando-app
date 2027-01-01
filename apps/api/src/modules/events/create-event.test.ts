import type { EventCreated } from '@qando/contracts/management';
import { closingInstant, type NewEvent } from '@qando/domain';
import { describe, expect, it } from 'vitest';
import {
  createEvent,
  createEventOnce,
  type EventInput,
  type EventSending,
  type NewEvents,
  type OnceStored,
} from './create-event.js';

// 10:00 in Madrid on 15 June 2026.
const morning = new Date('2026-06-15T08:00:00Z');

const links: EventCreated = {
  participationId: 'uHuaiU4BzZfa7oUR2OC3QQ',
  resultsId: 'Re0YVYWmRfkSlDvhAzL-Yw',
};

const sending: EventSending = {
  managementToken: 'Zx81aB2cD4eF6gH8iJ0kLm',
  idempotencyKey: 'dR4fT0fC3n4D3v3r4n0_-1',
};

const wholeDay = (date: string) => ({ dates: { kind: 'single', date }, time: null }) as const;

const cena: EventInput = {
  title: ' Cena de verano ',
  organizerName: 'Ana',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  voterIdentity: 'named',
  options: [wholeDay('2026-07-10'), wholeDay('2026-07-06')],
};

const unnamed: EventInput = { ...cena, organizerName: undefined };

function storedEvents(
  answer: EventCreated | 'taken' = links,
  accountName = 'Ana',
  before?: EventCreated,
) {
  const stored: { ownerId: string; sending: EventSending; event: NewEvent; name: string }[] = [];
  const newEvents: NewEvents = {
    create: (ownerId, sent, event, name) => {
      stored.push({ ownerId, sending: sent, event, name });
      return Promise.resolve(answer);
    },
    sentBefore: (ownerId, sent) =>
      Promise.resolve(ownerId === 'ana' && sent === sending ? before : undefined),
    createOnce: () => Promise.reject(new Error('Not created once in this test')),
    accountName: (ownerId) => Promise.resolve(ownerId === 'ana' ? accountName : ''),
  };
  return { stored, newEvents };
}

describe('createEvent', () => {
  it('stores the event as the domain checked it, owned by the account, as it was sent, and the name for an account without one, and answers its links', async () => {
    const { stored, newEvents } = storedEvents(links, '');

    const creation = await createEvent(
      newEvents,
      'ana',
      sending,
      { ...cena, organizerName: ' Ana ' },
      morning,
    );

    expect(creation).toEqual({ status: 'created', links });
    expect(stored).toEqual([
      {
        ownerId: 'ana',
        sending,
        name: 'Ana',
        event: {
          title: 'Cena de verano',
          note: null,
          timeZone: 'Europe/Madrid',
          deadline: '2026-07-01',
          closesAt: closingInstant('2026-07-01', 'Europe/Madrid'),
          voterIdentity: 'named',
          options: [wholeDay('2026-07-06'), wholeDay('2026-07-10')],
        },
      },
    ]);
  });

  it('stores nothing and answers every problem of an event that breaks the rules', async () => {
    const { stored, newEvents } = storedEvents(links, '');
    const coffee = {
      dates: { kind: 'single', date: '2026-07-10' },
      time: { kind: 'range', start: '20:00', end: '20:30' },
    } as const;

    const creation = await createEvent(
      newEvents,
      'ana',
      sending,
      { ...cena, organizerName: 'A', options: [wholeDay('2026-06-14'), coffee] },
      morning,
    );

    expect(creation).toEqual({
      status: 'rejected',
      problems: [
        { code: 'NAME_TOO_SHORT' },
        { code: 'DATE_PAST', index: 0 },
        { code: 'TIME_RANGE_WITHIN_ONE_HOUR', index: 1 },
      ],
    });
    expect(stored).toEqual([]);
  });

  it.each([undefined, 'Bea', 'A', '  '])(
    'keeps the name of an account that has one, whatever name is sent ("%s")',
    async (organizerName) => {
      const { stored, newEvents } = storedEvents();

      const creation = await createEvent(
        newEvents,
        'ana',
        sending,
        { ...cena, organizerName },
        morning,
      );

      expect(creation.status).toBe('created');
      expect(stored.map(({ name }) => name)).toEqual(['Ana']);
    },
  );

  it.each([
    ['no name', undefined],
    ['a name of spaces', '  '],
  ])('stores nothing for an account without a name and %s', async (_case, organizerName) => {
    const { stored, newEvents } = storedEvents(links, '');

    const creation = await createEvent(
      newEvents,
      'ana',
      sending,
      { ...cena, organizerName },
      morning,
    );

    expect(creation).toEqual({ status: 'rejected', problems: [{ code: 'NAME_MISSING' }] });
    expect(stored).toEqual([]);
  });

  it('answers the event an earlier send stored once its deadline has gone past', async () => {
    const before = {
      ...links,
      earlier: { deadline: '2026-06-14', votingOpen: true, opensWithToken: true },
    };
    const { stored, newEvents } = storedEvents(links, 'Ana', before);

    const creation = await createEvent(
      newEvents,
      'ana',
      sending,
      { ...cena, deadline: '2026-06-14' },
      morning,
    );

    expect(creation).toEqual({ status: 'created', links: before });
    expect(stored).toEqual([]);
  });

  it('refuses a token that holds an event of another account', async () => {
    const { newEvents } = storedEvents('taken');

    const creation = await createEvent(newEvents, 'ana', sending, cena, morning);

    expect(creation).toEqual({
      status: 'rejected',
      problems: [{ code: 'MANAGEMENT_TOKEN_TAKEN' }],
    });
  });

  it('takes today from the time given, in the event’s time zone', async () => {
    const { stored, newEvents } = storedEvents();
    const options = [wholeDay('2026-06-14')];

    const madrid = await createEvent(newEvents, 'ana', sending, { ...cena, options }, morning);
    // 10:00 in Madrid is 21:00 of the 14th in Pago Pago (UTC−11).
    const pacific = await createEvent(
      newEvents,
      'ana',
      sending,
      { ...cena, timeZone: 'Pacific/Pago_Pago', deadline: '2026-06-14', options },
      morning,
    );

    expect(madrid.status).toBe('rejected');
    expect(pacific.status).toBe('created');
    expect(stored).toHaveLength(1);
  });
});

function storedOnce({
  answer = { links, organizerName: 'Ana G.' },
  accountName = 'Ana G.',
}: { answer?: OnceStored | { retryAt: Date }; accountName?: string } = {}) {
  const stored: { ownerId: string; event: NewEvent; name: string; rules: unknown }[] = [];
  const asked: string[] = [];
  const newEvents: NewEvents = {
    create: () => Promise.reject(new Error('No token is sent by an assistant')),
    sentBefore: () => Promise.reject(new Error('No key is sent by an assistant')),
    createOnce: (ownerId, event, name, rules) => {
      stored.push({ ownerId, event, name, rules });
      return Promise.resolve(answer);
    },
    accountName: (ownerId) => {
      asked.push(ownerId);
      return Promise.resolve(accountName);
    },
  };
  return { stored, asked, newEvents };
}

describe('createEventOnce', () => {
  it('stores the event as the domain checked it, once within 10 minutes and at most 10 an hour, and answers its title, its organizer and its links', async () => {
    const { stored, asked, newEvents } = storedOnce();

    const creation = await createEventOnce(newEvents, 'ana', unnamed, morning);

    expect(creation).toEqual({
      status: 'created',
      title: 'Cena de verano',
      organizerName: 'Ana G.',
      links,
    });
    expect(asked).toEqual(['ana']);
    expect(stored).toEqual([
      {
        ownerId: 'ana',
        name: 'Ana G.',
        event: {
          title: 'Cena de verano',
          note: null,
          timeZone: 'Europe/Madrid',
          deadline: '2026-07-01',
          closesAt: closingInstant('2026-07-01', 'Europe/Madrid'),
          voterIdentity: 'named',
          options: [wholeDay('2026-07-06'), wholeDay('2026-07-10')],
        },
        rules: { sameWithinMs: 10 * 60_000, atMost: { count: 10, withinMs: 60 * 60_000 } },
      },
    ]);
  });

  it.each(['Bea', 'A', '  '])(
    'keeps the name of an account that has one, whatever name is sent ("%s")',
    async (organizerName) => {
      const { stored, newEvents } = storedOnce();

      const creation = await createEventOnce(newEvents, 'ana', { ...cena, organizerName }, morning);

      expect(creation).toMatchObject({ status: 'created', organizerName: 'Ana G.' });
      expect(stored.map(({ name }) => name)).toEqual(['Ana G.']);
    },
  );

  it('gives the name sent, trimmed, to an account without one', async () => {
    const { stored, newEvents } = storedOnce({
      answer: { links, organizerName: 'Ana' },
      accountName: '',
    });

    const creation = await createEventOnce(
      newEvents,
      'ana',
      { ...cena, organizerName: ' Ana ' },
      morning,
    );

    expect(creation).toMatchObject({ status: 'created', organizerName: 'Ana' });
    expect(stored.map(({ name }) => name)).toEqual(['Ana']);
  });

  it('answers the name the store kept, given to the account while this call was on its way', async () => {
    const { newEvents } = storedOnce({
      answer: { links, organizerName: 'Bea' },
      accountName: '',
    });

    const creation = await createEventOnce(newEvents, 'ana', cena, morning);

    expect(creation).toMatchObject({ organizerName: 'Bea' });
  });

  it.each([
    ['no name', undefined, 'NAME_MISSING'],
    ['a name of spaces', '  ', 'NAME_MISSING'],
    ['a name too short', 'A', 'NAME_TOO_SHORT'],
  ])(
    'stores nothing for an account without a name and %s, and says it before the rest',
    async (_case, organizerName, code) => {
      const { stored, newEvents } = storedOnce({ accountName: '' });

      const creation = await createEventOnce(
        newEvents,
        'ana',
        { ...cena, organizerName, title: ' ' },
        morning,
      );

      expect(creation).toEqual({
        status: 'rejected',
        problems: [{ code }, { code: 'TITLE_MISSING' }],
      });
      expect(stored).toEqual([]);
    },
  );

  it('stores nothing and answers every problem of an event that breaks the rules', async () => {
    const { stored, newEvents } = storedOnce();

    const creation = await createEventOnce(
      newEvents,
      'ana',
      { ...cena, title: ' ', options: [], deadline: '2026-06-14' },
      morning,
    );

    expect(creation).toEqual({
      status: 'rejected',
      problems: [{ code: 'TITLE_MISSING' }, { code: 'NO_OPTIONS' }, { code: 'DEADLINE_PAST' }],
    });
    expect(stored).toEqual([]);
  });

  it.each([
    ['in whole seconds, rounded up', new Date(morning.getTime() + 754_200), 755],
    ['at least one second', new Date(morning.getTime() + 200), 1],
    ['at least one second, at the moment itself', morning, 1],
  ])(
    'answers how long to wait when the account created its 10 events of the hour, %s',
    async (_case, retryAt, seconds) => {
      const { newEvents } = storedOnce({ answer: { retryAt } });

      const creation = await createEventOnce(newEvents, 'ana', cena, morning);

      expect(creation).toEqual({ status: 'limited', retryAfterSeconds: seconds });
    },
  );
});
