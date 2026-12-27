import { voteTokenSchema, type Option, type PublicEvent } from '@qando/contracts';
import { isValidVoterName, sameVoterName } from '@qando/domain';
import { beforeEach, describe, expect, it } from 'vitest';

import { demoVotes, type Edges } from './demo-votes.ts';
import { planVotes } from './plan.ts';

const LINK = 'https://qando.app/vote/uHuaiU4BzZfa7oUR2OC3QQ';
const EVENT_URL = 'https://qando.app/api/public/events/uHuaiU4BzZfa7oUR2OC3QQ';
const VOTES_URL = `${EVENT_URL}/participations`;

const ids = [
  '0b6f4c1e-6f0a-4b5e-9a39-2c1c1f0e8a11',
  '1c7a5d2f-7a1b-4c6f-8b4a-3d2d2a1f9b22',
  '2d8b6e3a-8b2c-4d7a-9c5b-4e3e3b2a0c33',
  '3e9c7f4b-9c3d-4e8b-8d6c-5f4f4c3b1d44',
  '4fad8a5c-ad4e-4f9c-9e7d-6a5a5d4c2e55',
];

function event(changes: Partial<PublicEvent> = {}): PublicEvent {
  return {
    title: 'Cena de verano',
    organizerName: 'Ana',
    note: null,
    deadline: '2026-12-15',
    timeZone: 'Europe/Madrid',
    anonymous: false,
    voterIdentity: 'named',
    state: 'open',
    options: ids.map((id, day) => ({
      id,
      dates: { kind: 'single', date: `2026-12-${String(19 + day)}` },
      time: null,
    })),
    confirmedOption: null,
    ...changes,
  };
}

function failure(code: string, fields: Record<string, unknown> = {}): unknown {
  return { error: { code, message: 'No.', details: [], ...fields } };
}

function optionAt(place: number): Option {
  const option = api.event.options[place - 1];
  if (option === undefined) throw new Error(`The event has no option ${String(place)}`);
  return option;
}

interface Sent {
  readonly method: string;
  readonly url: string;
  readonly headers: Headers;
  readonly body: unknown;
}

type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

/** A stand-in for qando's public API. `answers` replace the next answers, one each, in turn. */
let api: { event: PublicEvent; answers: Answer[]; sent: Sent[] };
let printed: string[];
let waits: number[];

beforeEach(() => {
  api = { event: event(), answers: [], sent: [] };
  printed = [];
  waits = [];
});

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

async function fetchFromApi(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const body: unknown = request.method === 'POST' ? await request.json() : undefined;
  api.sent.push({ method: request.method, url: request.url, headers: request.headers, body });
  const answer = api.answers.shift();
  if (answer instanceof Error) throw answer;
  if (answer) return json(answer.status, answer.body ?? {}, answer.headers);
  if (request.method === 'GET') return json(200, api.event);
  return json(201, { participationId: '9a0b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d', repeated: false });
}

function run(...args: string[]): Promise<number> {
  return runWith(fetchFromApi, ...args);
}

function runWith(fetch: Edges['fetch'], ...args: string[]): Promise<number> {
  return demoVotes(args, {
    fetch,
    print: (line) => printed.push(line),
    wait: (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  });
}

const votesSent = () => api.sent.filter(({ method }) => method === 'POST');

describe('demoVotes', () => {
  it('reads the event, sends one vote per person and says how to vote live', async () => {
    const code = await run(LINK, '--names', 'Lucía, Marcos, Carmen, Javier, Elena, Pablo');

    expect(code).toBe(0);
    expect(printed.join('\n')).toBe(
      [
        '«Cena de verano», de «Ana»: 5 opciones, votan 6 personas.',
        '  1. sáb 19 dic  ← alternativa',
        '  2. dom 20 dic  ← gana',
        '  3. lun 21 dic  ← alternativa',
        '  4. mar 22 dic',
        '  5. mié 23 dic',
        '',
        '  ✓ Lucía   1 no puedo · 2 preferido · 3 disponible · 4 disponible · 5 no puedo',
        '  ✓ Marcos  1 disponible · 2 preferido · 3 no puedo · 4 disponible · 5 disponible',
        '  ✓ Carmen  1 disponible · 2 preferido · 3 disponible · 4 disponible · 5 disponible',
        '  ✓ Javier  1 preferido · 2 disponible · 3 disponible · 4 disponible · 5 disponible',
        '  ✓ Elena   1 preferido · 2 disponible · 3 disponible · 4 no puedo · 5 no puedo',
        '  ✓ Pablo   1 disponible · 2 no puedo · 3 preferido · 4 no puedo · 5 no puedo',
        '',
        'Enviados 6 votos. Resultado: gana 2 (dom 20 dic) con 3 «preferido»; alternativas: 1 (sáb 19 dic) con 2 y 3 (lun 21 dic) con 1; no asiste 1 de 6 en cada una. Se da por hecho que el evento no tenía otros votos.',
        '',
        'Para votar en directo sin cambiar el resultado, antes o después:',
        '  · disponible o preferido en 1, 2 y 3; no puedo en las demás;',
        '  · preferido solo en 2, o en ninguna.',
      ].join('\n'),
    );
  });

  it('sends the plan through the public API, each vote with a token of its own', async () => {
    await run(LINK, '--names', 'Lucía, Marcos, Carmen, Javier, Elena, Pablo');

    expect(api.sent[0]).toMatchObject({ method: 'GET', url: EVENT_URL, body: undefined });
    const plan = planVotes(api.event.options, 6, optionAt(2));
    const names = ['Lucía', 'Marcos', 'Carmen', 'Javier', 'Elena', 'Pablo'];
    expect(votesSent().map(({ url, body }) => ({ url, body }))).toEqual(
      plan.votes.map((votes, voter) => ({ url: VOTES_URL, body: { name: names[voter], votes } })),
    );
    const tokens = votesSent().map(({ headers }) => headers.get('x-vote-token'));
    for (const token of tokens) expect(voteTokenSchema.safeParse(token).success).toBe(true);
    expect(new Set(tokens).size).toBe(6);
    for (const { headers } of votesSent()) {
      expect(headers.get('content-type')).toBe('application/json');
    }
  });

  it('names six people when no names are given, and as many as --people asks', async () => {
    await run(LINK);
    expect(votesSent().map(({ body }) => (body as { name: string }).name)).toEqual([
      'Lucía',
      'Marcos',
      'Carmen',
      'Javier',
      'Elena',
      'Pablo',
    ]);

    api.sent = [];
    await run(LINK, '--people', '30');
    const names = votesSent().map(({ body }) => (body as { name: string }).name);
    expect(names).toHaveLength(30);
    expect(names.filter((name) => isValidVoterName(name))).toEqual(names);
    expect(
      names.filter(
        (name, index) => names.findIndex((other) => sameVoterName(other, name)) !== index,
      ),
    ).toEqual([]);
    expect(names.slice(-1)).toEqual(['Tomás']);
  });

  it('makes the option --gana names the winner, its neighbours the alternatives', async () => {
    await run(LINK, '--gana', '5', '--people', '3');

    const plan = planVotes(api.event.options, 3, optionAt(5));
    expect(votesSent().map(({ body }) => (body as { votes: unknown }).votes)).toEqual(plan.votes);
    expect(printed.slice(1, 6)).toEqual([
      '  1. sáb 19 dic',
      '  2. dom 20 dic',
      '  3. lun 21 dic  ← alternativa',
      '  4. mar 22 dic  ← alternativa',
      '  5. mié 23 dic  ← gana',
    ]);
    expect(printed).toContain(
      'Enviados 3 votos. Resultado: gana 5 (mié 23 dic) con 2 «preferido»; alternativas: 3 (lun 21 dic) con 1 y 4 (mar 22 dic) con 0; no asiste 1 de 3 en cada una. Se da por hecho que el evento no tenía otros votos.',
    );
    expect(printed.slice(-2)).toEqual([
      '  · disponible o preferido en 3, 4 y 5; no puedo en las demás;',
      '  · preferido solo en 5, o en ninguna.',
    ]);
  });

  it('says how many of the voters do not attend each of the three', async () => {
    await run(LINK, '--people', '12');
    expect(printed).toContain(
      'Enviados 12 votos. Resultado: gana 2 (dom 20 dic) con 6 «preferido»; alternativas: 1 (sáb 19 dic) con 4 y 3 (lun 21 dic) con 2; no asisten 2 de 12 en cada una. Se da por hecho que el evento no tenía otros votos.',
    );
  });

  it('sends nothing to an event that asks its voters for an email', async () => {
    api.event = event({ voterIdentity: 'verified' });

    const code = await run(LINK);

    expect(code).toBe(1);
    expect(printed).toEqual([
      '«Cena de verano» pide un email confirmado para votar: no se envía nada.',
    ]);
    expect(votesSent()).toEqual([]);
  });

  it('sends no names to an anonymous event, and counts the names given', async () => {
    api.event = event({ anonymous: true, voterIdentity: 'anonymous' });
    await run(LINK, '--names', 'Lucía, Marcos, Carmen');

    expect(votesSent().map(({ body }) => Object.keys(body as object))).toEqual([
      ['votes'],
      ['votes'],
      ['votes'],
    ]);
    expect(printed[0]).toBe(
      '«Cena de verano», de «Ana»: 5 opciones, votan 3 personas. El evento es anónimo: no se envían nombres.',
    );
    expect(printed.filter((line) => line.startsWith('  ✓ '))).toEqual([
      '  ✓ Persona 1  1 no puedo · 2 preferido · 3 disponible · 4 disponible · 5 no puedo',
      '  ✓ Persona 2  1 disponible · 2 preferido · 3 no puedo · 4 no puedo · 5 disponible',
      '  ✓ Persona 3  1 preferido · 2 no puedo · 3 disponible · 4 no puedo · 5 no puedo',
    ]);
  });

  it('says so when the event has fewer than three options', async () => {
    api.event = event({ options: event().options.slice(0, 2) });
    await run(LINK, '--people', '4');
    expect(printed.slice(0, 4)).toEqual([
      '«Cena de verano», de «Ana»: 2 opciones, votan 4 personas.',
      '  1. sáb 19 dic  ← alternativa',
      '  2. dom 20 dic  ← gana',
      'Con 2 opciones solo hay una alternativa.',
    ]);
    expect(printed).toContain(
      'Enviados 4 votos. Resultado: gana 2 (dom 20 dic) con 2 «preferido»; alternativa: 1 (sáb 19 dic) con 1; no asiste 1 de 4 en cada una. Se da por hecho que el evento no tenía otros votos.',
    );
    expect(printed.slice(-2)).toEqual([
      '  · disponible o preferido en 1 y 2;',
      '  · preferido solo en 2, o en ninguna.',
    ]);

    printed = [];
    api.event = event({ options: event().options.slice(0, 1) });
    await run(LINK, '--people', '4');
    expect(printed.slice(0, 3)).toEqual([
      '«Cena de verano», de «Ana»: 1 opción, votan 4 personas.',
      '  1. sáb 19 dic  ← gana',
      'Con 1 opción no hay alternativas.',
    ]);
    expect(printed).toContain(
      'Enviados 4 votos. Resultado: gana 1 (sáb 19 dic) con 2 «preferido»; sin alternativas; no asiste 1 de 4. Se da por hecho que el evento no tenía otros votos.',
    );
    expect(printed.slice(-2)).toEqual([
      '  · disponible o preferido en 1;',
      '  · preferido solo en 1, o en ninguna.',
    ]);
  });

  it.each([
    { state: 'closed', message: 'La votación de «Cena de verano» está cerrada: no se envía nada.' },
    {
      state: 'confirmed',
      message: '«Cena de verano» ya tiene la fecha confirmada: no se envía nada.',
    },
  ] as const)('sends nothing when the event is $state', async ({ state, message }) => {
    api.event = event({ state });
    expect(await run(LINK)).toBe(1);
    expect(printed).toEqual([message]);
    expect(votesSent()).toEqual([]);
  });

  it.each([
    { status: 404, body: failure('NOT_FOUND'), message: 'No hay ningún evento con este enlace.' },
    {
      status: 410,
      body: failure('EVENT_CANCELLED', { title: 'Cena de verano' }),
      message: '«Cena de verano» está cancelado: no se envía nada.',
    },
    {
      status: 500,
      body: failure('INTERNAL'),
      message: 'qando ha respondido 500 al leer el evento.',
    },
    { status: 200, body: { title: 'Cena' }, message: 'qando ha respondido 200 al leer el evento.' },
    { status: 503, body: event(), message: 'qando ha respondido 503 al leer el evento.' },
  ])('stops when reading the event answers $status', async ({ status, body, message }) => {
    api.answers = [{ status, body }];
    expect(await run(LINK)).toBe(1);
    expect(printed).toEqual([message]);
    expect(votesSent()).toEqual([]);
  });

  it('waits as long as qando asks when there are too many requests, and sends the same vote again', async () => {
    api.answers = [
      { status: 200, body: event() },
      { status: 429, body: failure('RATE_LIMITED'), headers: { 'retry-after': '12' } },
    ];
    expect(await run(LINK, '--people', '3')).toBe(0);

    expect(waits).toEqual([12_000]);
    expect(printed).toContain('  Demasiadas peticiones seguidas: espero 12 s…');
    const sent = votesSent();
    expect(sent).toHaveLength(4);
    expect(sent[1]?.headers.get('x-vote-token')).toBe(sent[0]?.headers.get('x-vote-token'));
    expect(sent[1]?.body).toEqual(sent[0]?.body);
  });

  it('waits a minute when qando does not say how long, and gives up after three waits', async () => {
    const tooMany = { status: 429, body: failure('RATE_LIMITED') };
    api.answers = [{ status: 200, body: event() }, tooMany, tooMany, tooMany, tooMany];
    expect(await run(LINK)).toBe(1);

    expect(waits).toEqual([60_000, 60_000, 60_000]);
    expect(printed.slice(-1)).toEqual([
      'qando no acepta más peticiones por ahora. Enviados 0 de 6 votos: el resultado ya no será el previsto, mejor en otro evento.',
    ]);
  });

  it.each([
    {
      answer: { status: 409, body: failure('VOTING_CLOSED') },
      message: 'La votación se ha cerrado mientras se votaba.',
    },
    {
      answer: { status: 409, body: failure('OPTIONS_CHANGED') },
      message: 'Las opciones del evento han cambiado mientras se votaba.',
    },
    {
      answer: { status: 400, body: failure('VALIDATION_FAILED') },
      message: 'qando ha rechazado el voto de «Carmen» (400).',
    },
    {
      answer: { status: 422, body: 'Unprocessable' },
      message: 'qando ha rechazado el voto de «Carmen» (422).',
    },
  ])('stops at the vote qando does not take: $message', async ({ answer, message }) => {
    api.answers = [
      { status: 200, body: event() },
      { status: 201, body: { participationId: ids[0], repeated: false } },
    ];
    api.answers.push({ status: 201, body: { participationId: ids[1], repeated: false } }, answer);
    expect(await run(LINK, '--names', 'Lucía, Marcos, Carmen, Javier')).toBe(1);

    expect(printed.slice(-3)).toEqual([
      '  ✓ Marcos  1 disponible · 2 preferido · 3 no puedo · 4 disponible · 5 disponible',
      '',
      `${message} Enviados 2 de 4 votos: el resultado ya no será el previsto, mejor en otro evento.`,
    ]);
  });

  it('gives the reason of the network when it has one', async () => {
    api.answers = [new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })];
    expect(await run(LINK)).toBe(1);
    expect(printed).toEqual(['No se ha podido llegar a https://qando.app (connect ECONNREFUSED).']);
  });

  it.each([
    { lost: new TypeError('fetch failed') },
    { lost: { status: 500, body: failure('INTERNAL_ERROR') } },
    { lost: { status: 502, body: 'Bad gateway' } },
    { lost: { status: 520, body: '' } },
    { lost: { status: 524, body: '' } },
  ])('sends the same vote again when its answer is lost: $lost', async ({ lost }) => {
    api.answers = [{ status: 200, body: event() }, lost];
    expect(await run(LINK, '--people', '3')).toBe(0);

    expect(waits).toEqual([5000]);
    expect(printed).toContain(
      '  No sé si el voto ha llegado: espero 5 s y lo envío otra vez (no se guarda dos veces)…',
    );
    const sent = votesSent();
    expect(sent).toHaveLength(4);
    expect(sent[1]?.headers.get('x-vote-token')).toBe(sent[0]?.headers.get('x-vote-token'));
    expect(sent[1]?.body).toEqual(sent[0]?.body);
  });

  it.each([
    {
      lost: new TypeError('fetch failed'),
      reason: 'No se ha podido llegar a https://qando.app (fetch failed).',
    },
    { lost: { status: 524, body: '' }, reason: 'qando ha respondido 524.' },
  ])(
    'stops when the answers keep being lost, saying the vote may be stored: $reason',
    async ({ lost, reason }) => {
      const stored = { status: 201, body: { participationId: ids[0], repeated: false } };
      api.answers = [{ status: 200, body: event() }, stored, lost, lost, lost, lost];
      expect(await run(LINK, '--names', 'Lucía, Marcos, Carmen')).toBe(1);

      expect(waits).toEqual([5000, 5000, 5000]);
      expect(printed.slice(-1)).toEqual([
        `${reason} Enviados 1 de 3 votos, y quizá también el de «Marcos»: el resultado ya no será el previsto, mejor en otro evento.`,
      ]);
    },
  );

  it.each([
    {
      answer: { status: 404, body: failure('NOT_FOUND') },
      reason: 'qando ha rechazado el voto de «Marcos» (404).',
    },
    {
      answer: { status: 409, body: failure('VOTING_CLOSED') },
      reason: 'La votación se ha cerrado mientras se votaba.',
    },
  ])(
    'still says a vote may be stored when it stops after a lost answer: $reason',
    async ({ answer, reason }) => {
      const stored = { status: 201, body: { participationId: ids[0], repeated: false } };
      api.answers = [{ status: 200, body: event() }, stored, { status: 502, body: '' }, answer];
      expect(await run(LINK, '--names', 'Lucía, Marcos, Carmen')).toBe(1);

      expect(printed.slice(-1)).toEqual([
        `${reason} Enviados 1 de 3 votos, y quizá también el de «Marcos»: el resultado ya no será el previsto, mejor en otro evento.`,
      ]);
    },
  );

  it('sends the votes where the link leads when another address answers it', async () => {
    const moved = 'http://www.qando.app/vote/uHuaiU4BzZfa7oUR2OC3QQ';
    const code = await runWith(async (url, init) => {
      if (!url.startsWith('http://www.')) return fetchFromApi(url, init);
      // What fetch does with a 301: a POST comes back as a GET without its body, which no route
      // of qando answers.
      if (init?.method === 'POST') return json(404, failure('NOT_FOUND'));
      const answer = await fetchFromApi(url.replace('http://www.', 'https://'), init);
      Object.defineProperty(answer, 'url', { value: url.replace('http://www.', 'https://') });
      return answer;
    }, moved);

    expect(code).toBe(0);
    expect(votesSent().map(({ url }) => url)).toEqual(Array.from({ length: 6 }, () => VOTES_URL));
  });

  it('names the code of the network when its reason has no words', async () => {
    const refused = Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' });
    api.answers = [new TypeError('fetch failed', { cause: refused })];
    expect(await run(LINK)).toBe(1);
    expect(printed).toEqual(['No se ha podido llegar a https://qando.app (ECONNREFUSED).']);

    printed = [];
    api.answers = [new TypeError('fetch failed', { cause: new AggregateError([], '') })];
    expect(await run(LINK)).toBe(1);
    expect(printed).toEqual(['No se ha podido llegar a https://qando.app (fetch failed).']);
  });

  it('waits a second when qando asks for one', async () => {
    api.answers = [{ status: 429, body: failure('RATE_LIMITED'), headers: { 'retry-after': '1' } }];
    expect(await run(LINK)).toBe(0);
    expect(waits).toEqual([1000]);
  });

  it('says what the network threw when it is not an error', async () => {
    const code = await demoVotes([LINK], {
      // the case under test
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      fetch: () => Promise.reject('offline'),
      print: (line) => printed.push(line),
      wait: () => Promise.resolve(),
    });
    expect(code).toBe(1);
    expect(printed).toEqual(['No se ha podido llegar a https://qando.app (offline).']);
  });

  it('lets a failure of its own through, not as a refusal', async () => {
    const failing = demoVotes([LINK], {
      fetch: fetchFromApi,
      print: () => {
        throw new Error('The terminal is closed');
      },
      wait: () => Promise.resolve(),
    });
    await expect(failing).rejects.toThrow('The terminal is closed');
  });

  it('takes up to thirty names, and leaves out the empty ones a comma leaves', async () => {
    const thirty = Array.from({ length: 30 }, (_, index) => `Persona ${String(index + 1)}`);
    expect(await run(LINK, '--names', `${thirty.join(', ')},`)).toBe(0);
    expect(votesSent().map(({ body }) => (body as { name: string }).name)).toEqual(thirty);
  });

  it('says nothing of the options when the event has three', async () => {
    api.event = event({ options: event().options.slice(0, 3) });
    await run(LINK);
    expect(printed.slice(3, 5)).toEqual(['  3. lun 21 dic  ← alternativa', '']);
  });

  it('reads a link without its protocol, as the pages show it, as https', async () => {
    expect(await run('qando.app/vote/uHuaiU4BzZfa7oUR2OC3QQ')).toBe(0);
    expect(api.sent[0]?.url).toBe(EVENT_URL);
  });

  it('says so when qando cannot be reached at all', async () => {
    api.answers = [new TypeError('fetch failed')];
    expect(await run('http://localhost:4200/vote/abc/')).toBe(1);
    expect(api.sent[0]?.url).toBe('http://localhost:4200/api/public/events/abc');
    expect(printed).toEqual(['No se ha podido llegar a http://localhost:4200 (fetch failed).']);
  });

  it.each([
    { args: [], message: 'Falta el enlace de votación.' },
    {
      args: ['https://qando.app/manage/abc'],
      message: '«https://qando.app/manage/abc» no es un enlace de votación (…/vote/<id>).',
    },
    { args: ['abc'], message: '«abc» no es un enlace de votación (…/vote/<id>).' },
    { args: ['qando app'], message: '«qando app» no es un enlace de votación (…/vote/<id>).' },
    {
      args: [LINK, LINK],
      message: 'Sobra «https://qando.app/vote/uHuaiU4BzZfa7oUR2OC3QQ»: solo va un enlace.',
    },
    { args: [LINK, '--nombres', 'Ana'], message: 'No conozco la opción «--nombres».' },
    { args: [LINK, '--names'], message: '«--names» lleva un valor detrás.' },
    {
      args: [LINK, '--names', 'Lucía, M, Carmen'],
      message: 'Cada nombre lleva de 2 a 30 caracteres: «M».',
    },
    { args: [LINK, '--names', 'Lucía, Marcos'], message: 'Hacen falta de 3 a 30 nombres; hay 2.' },
    {
      args: [LINK, '--names', Array.from({ length: 31 }, (_, index) => `P${String(index)}`).join()],
      message: 'Hacen falta de 3 a 30 nombres; hay 31.',
    },
    {
      args: ['https://qando.app/x/vote/abc'],
      message: '«https://qando.app/x/vote/abc» no es un enlace de votación (…/vote/<id>).',
    },
    {
      args: ['https://qando.app/vote/abc/results'],
      message: '«https://qando.app/vote/abc/results» no es un enlace de votación (…/vote/<id>).',
    },
    { args: [LINK, '--names', 'Lucía, Marcos, lucía'], message: '«lucía» está repetido.' },
    { args: [LINK, '--people', '2'], message: '--people es un número de 3 a 30: «2».' },
    { args: [LINK, '--people', '31'], message: '--people es un número de 3 a 30: «31».' },
    { args: [LINK, '--people', 'seis'], message: '--people es un número de 3 a 30: «seis».' },
    { args: [LINK, '--people', '4.5'], message: '--people es un número de 3 a 30: «4.5».' },
    {
      args: [LINK, '--names', 'Lucía, Marcos, Carmen', '--people', '3'],
      message: 'Usa --names o --people, no los dos.',
    },
  ])('refuses $args before any request', async ({ args, message }) => {
    expect(await run(...args)).toBe(1);
    expect(printed).toEqual([
      message,
      'Uso: npm run demo:votes -- <enlace de votación> [--names "Lucía, Marcos, …"] [--people N] [--gana N]',
    ]);
    expect(api.sent).toEqual([]);
  });

  it.each(['0', '6', 'dos'])(
    'refuses --gana %s once it knows the event has five options',
    async (place) => {
      expect(await run(LINK, '--gana', place)).toBe(1);
      expect(printed).toEqual([
        `--gana es un número de 1 a 5, el lugar de la opción que gana: «${place}».`,
      ]);
      expect(votesSent()).toEqual([]);
    },
  );

  it('sends nothing to an event without options', async () => {
    api.event = event({ options: [] });
    expect(await run(LINK)).toBe(1);
    expect(printed).toEqual(['«Cena de verano» no tiene opciones: no se envía nada.']);
    expect(votesSent()).toEqual([]);
  });

  it('makes the only option the winner of an event with one', async () => {
    api.event = event({ options: event().options.slice(0, 1) });
    await run(LINK);
    expect(printed[1]).toBe('  1. sáb 19 dic  ← gana');
  });
});
