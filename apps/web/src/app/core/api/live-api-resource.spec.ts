import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Results, resultsEndpoint } from '@qando/contracts';
import { liveApiResource } from './live-api-resource';

const EVERY = 5_000;

/** Results of an event with `voters` voters and nothing else to show. */
function results(voters: number): Results {
  return {
    title: 'Cena de verano',
    timeZone: 'Europe/Madrid',
    final: false,
    outcome: 'no-votes',
    voters,
    attending: voters,
    notAttending: 0,
    winnersListed: false,
    winners: [],
    alternatives: [],
    confirmedOption: null,
  };
}

describe('liveApiResource', () => {
  let httpTesting: HttpTestingController;
  let page: EnvironmentInjector;
  let pageGone: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    page = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    pageGone = false;
  });

  afterEach(() => {
    if (!pageGone) page.destroy();
    httpTesting.verify();
    Reflect.deleteProperty(document, 'visibilityState');
    // The spies on the timers and the document go before the fake timers, or a later spec's
    // restore would put this spec's fake timers back for every spec after it.
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function readResults(resultsId = signal('Qw7p2'), paused = signal(false)) {
    const live = runInInjectionContext(page, () =>
      liveApiResource(resultsEndpoint, () => ({ resultsId: resultsId() }), {
        everyMs: EVERY,
        paused,
      }),
    );
    TestBed.tick();
    return live;
  }

  /** Lets the answers given reach the resource. */
  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
  }

  /** The one read of the results link `resultsId` sent and still unanswered. */
  function read(resultsId = 'Qw7p2'): TestRequest {
    return httpTesting.expectOne(`/api/results/${resultsId}`);
  }

  /** Lets `ms` go by, and the reads they bring reach the testing backend. */
  async function wait(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
  }

  /** The page goes out of sight or comes back. */
  function sight(state: DocumentVisibilityState): void {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    TestBed.tick();
  }

  /** Opens the results, shown with one voter. */
  async function shown(paused = signal(false)) {
    const live = readResults(signal('Qw7p2'), paused);
    read().flush(results(1));
    await settle();
    return live;
  }

  it('reads the endpoint as the page opens, and shows its success body', async () => {
    const live = await shown();

    expect(live.value()).toEqual(results(1));
  });

  it('reads it again every 5 seconds while the page is in sight, and shows what changed', async () => {
    const live = await shown();

    await wait(EVERY - 1);
    httpTesting.expectNone('/api/results/Qw7p2');
    await wait(1);
    read().flush(results(2));
    await settle();

    expect(live.value()).toEqual(results(2));

    await wait(EVERY);
    read().flush(results(3));
    await settle();

    expect(live.value()).toEqual(results(3));
  });

  it('keeps the value it shows when the results are the same', async () => {
    const live = await shown();
    const before = live.value();

    await wait(EVERY);
    read().flush(results(1));
    await settle();

    expect(live.value()).toBe(before);
  });

  it('reads nothing while the page is out of sight, and reads at once as it comes back', async () => {
    const live = await shown();

    sight('hidden');
    await wait(4 * EVERY);
    httpTesting.expectNone('/api/results/Qw7p2');

    sight('visible');
    read().flush(results(2));
    await settle();
    expect(live.value()).toEqual(results(2));

    // The turn starts again from the read it just made.
    await wait(EVERY - 1);
    httpTesting.expectNone('/api/results/Qw7p2');
    await wait(1);
    read().flush(results(2));
  });

  it('coming back into sight before its turn, reads at once and the next turn is 5 seconds after', async () => {
    await shown();

    await wait(2_000);
    sight('visible');
    read().flush(results(1));
    await settle();

    await wait(EVERY - 1);
    httpTesting.expectNone('/api/results/Qw7p2');
    await wait(1);
    read().flush(results(1));
  });

  it('does not send a second read while one is still unanswered', async () => {
    await shown();

    await wait(EVERY);
    const first = read();
    await wait(EVERY);
    sight('visible');
    httpTesting.expectNone('/api/results/Qw7p2');

    first.flush(results(2));
    await settle();
    await wait(EVERY);
    read().flush(results(2));
  });

  /** Answers `request` with an error of `status`, with the headers given. */
  function failWith(request: TestRequest, status: number, headers = {}): void {
    request.flush(null, { status, statusText: 'Error', headers: new HttpHeaders(headers) });
  }

  describe('a read again that fails on the way keeps the results shown, and the next turn tries again', () => {
    const failures: [string, (request: TestRequest) => void][] = [
      [
        'no answer',
        (request) => {
          request.error(new ProgressEvent('error'));
        },
      ],
      ...[408, 500, 503].map((status): [string, (request: TestRequest) => void] => [
        `an answer ${String(status)}`,
        (request) => {
          failWith(request, status);
        },
      ]),
      [
        'an answer outside the contract',
        (request) => {
          request.flush({ voters: 'many' });
        },
      ],
    ];

    it.each(failures)('%s', async (_, fail) => {
      const live = await shown();

      await wait(EVERY);
      fail(read());
      await settle();

      expect(live.hasValue()).toBe(true);
      expect(live.value()).toEqual(results(1));
      expect(live.error()).toBeUndefined();

      await wait(EVERY);
      read().flush(results(2));
      await settle();
      expect(live.value()).toEqual(results(2));
    });
  });

  it.each([400, 404, 410])(
    'shows a refusal of the request (%i) as on arrival, and reads nothing more',
    async (status) => {
      const live = await shown();

      await wait(EVERY);
      failWith(read(), status);
      await settle();

      expect(live.hasValue()).toBe(false);
      expect(live.error()).toMatchObject({ status });

      await wait(4 * EVERY);
      httpTesting.expectNone('/api/results/Qw7p2');
    },
  );

  it.each([429, 503])(
    'after an answer %i that asks to wait, keeps the results and waits the seconds asked',
    async (status) => {
      const live = await shown();

      await wait(EVERY);
      failWith(read(), status, { 'Retry-After': '30' });
      await settle();
      expect(live.value()).toEqual(results(1));

      sight('visible');
      await wait(30_000 - 1);
      httpTesting.expectNone('/api/results/Qw7p2');
      await wait(1);
      read().flush(results(2));
      await settle();
      expect(live.value()).toEqual(results(2));
    },
  );

  it('checks a far Retry-After again at each turn, never with a timer longer than a turn', async () => {
    await shown();
    await wait(EVERY);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    failWith(read(), 503, { 'Retry-After': String(40 * 24 * 3600) });
    await settle();

    await wait(60_000);

    httpTesting.expectNone('/api/results/Qw7p2');
    expect(timers.mock.calls.filter(([, ms]) => Number(ms) > EVERY)).toEqual([]);
  });

  it('waits until the date a Retry-After names', async () => {
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const live = await shown();

    await wait(EVERY);
    failWith(read(), 503, { 'Retry-After': 'Tue, 01 Dec 2026 10:00:35 GMT' });
    await settle();

    await wait(30_000 - 1);
    httpTesting.expectNone('/api/results/Qw7p2');
    await wait(1);
    read().flush(results(2));
    await settle();
    expect(live.value()).toEqual(results(2));
  });

  it('waits for the first read as long as it takes', async () => {
    const live = readResults();

    await wait(20_000);
    read().flush(results(1));
    await settle();

    expect(live.value()).toEqual(results(1));
  });

  it('gives up a read again unanswered after 10 seconds, keeps the results, and reads again', async () => {
    const live = await shown();

    await wait(EVERY);
    const stalled = read();
    await wait(10_000);

    expect(stalled.cancelled).toBe(true);
    expect(live.value()).toEqual(results(1));
    expect(live.error()).toBeUndefined();

    await wait(EVERY);
    read().flush(results(2));
    await settle();
    expect(live.value()).toEqual(results(2));
  });

  it('reads again at the next turn when the time to wait cannot be read', async () => {
    await shown();

    await wait(EVERY);
    failWith(read(), 429, { 'Retry-After': 'soon' });
    await settle();

    await wait(EVERY);
    read().flush(results(2));
  });

  it('reads nothing again while its first read failed, until the page retries', async () => {
    const live = readResults();
    read().flush(null, { status: 503, statusText: 'Service Unavailable' });
    await settle();
    expect(live.error()).toMatchObject({ status: 503 });

    await wait(4 * EVERY);
    httpTesting.expectNone('/api/results/Qw7p2');

    live.reload();
    TestBed.tick();
    read().flush(results(1));
    await settle();
    expect(live.value()).toEqual(results(1));
  });

  it('reads the new link when the parameters change, never showing the old results for it', async () => {
    const resultsId = signal('Qw7p2');
    const live = readResults(resultsId);
    read().flush(results(1));
    await settle();

    resultsId.set('Zx9k4');
    TestBed.tick();
    read('Zx9k4').flush(null, { status: 503, statusText: 'Service Unavailable' });
    await settle();

    expect(live.hasValue()).toBe(false);
    expect(live.error()).toMatchObject({ status: 503 });
  });

  it('back on the first link before the second answered, a failed read of it is an error', async () => {
    const resultsId = signal('Qw7p2');
    const live = readResults(resultsId);
    read().flush(results(1));
    await settle();

    resultsId.set('Zx9k4');
    TestBed.tick();
    resultsId.set('Qw7p2');
    TestBed.tick();
    httpTesting.expectOne('/api/results/Zx9k4');
    failWith(read(), 503);
    await settle();

    expect(live.hasValue()).toBe(false);
    expect(live.error()).toMatchObject({ status: 503 });
  });

  it("leaves a link's wait behind when another link is opened", async () => {
    const resultsId = signal('Qw7p2');
    const live = readResults(resultsId);
    read().flush(results(1));
    await settle();
    await wait(EVERY);
    failWith(read(), 503, { 'Retry-After': '60' });
    await settle();

    resultsId.set('Zx9k4');
    TestBed.tick();
    read('Zx9k4').flush(results(2));
    await settle();
    await wait(EVERY);

    read('Zx9k4').flush(results(3));
    await settle();
    expect(live.value()).toEqual(results(3));
  });

  describe('paused', () => {
    it('as a refusal is on its way, keeps the results on screen until it goes on', async () => {
      const paused = signal(false);
      const live = await shown(paused);

      await wait(EVERY);
      const onItsWay = read();
      paused.set(true);
      TestBed.tick();
      failWith(onItsWay, 410);
      await settle();
      expect(live.value()).toEqual(results(1));

      paused.set(false);
      TestBed.tick();
      failWith(read(), 410);
      await settle();
      expect(live.error()).toMatchObject({ status: 410 });
    });

    it("shows a link's first results, paused or not", async () => {
      const live = readResults(signal('Qw7p2'), signal(true));

      read().flush(results(1));
      await settle();

      expect(live.value()).toEqual(results(1));
    });

    it('as a read again is on its way, keeps the results on screen until it goes on', async () => {
      const paused = signal(false);
      const live = await shown(paused);

      await wait(EVERY);
      const onItsWay = read();
      paused.set(true);
      TestBed.tick();
      onItsWay.flush(results(2));
      await settle();
      expect(live.value()).toEqual(results(1));

      paused.set(false);
      TestBed.tick();
      read().flush(results(2));
      await settle();
      expect(live.value()).toEqual(results(2));
    });

    it('reads nothing, even coming back into sight, and reads at once when it goes on', async () => {
      const paused = signal(false);
      const live = await shown(paused);

      paused.set(true);
      TestBed.tick();
      await wait(4 * EVERY);
      sight('visible');
      httpTesting.expectNone('/api/results/Qw7p2');

      paused.set(false);
      TestBed.tick();
      read().flush(results(2));
      await settle();
      expect(live.value()).toEqual(results(2));

      await wait(EVERY);
      read().flush(results(2));
    });
  });

  it('stops reading once its page is gone, leaving no timer nor listener', async () => {
    const watch = vi.spyOn(document, 'addEventListener');
    const unwatch = vi.spyOn(document, 'removeEventListener');
    await shown();
    const listener = watch.mock.calls.find(([type]) => type === 'visibilitychange')?.[1];

    page.destroy();
    pageGone = true;

    expect(listener).toBeDefined();
    expect(unwatch).toHaveBeenCalledWith('visibilitychange', listener);
    expect(vi.getTimerCount()).toBe(0);
    await wait(4 * EVERY);
    sight('visible');
    httpTesting.expectNone('/api/results/Qw7p2');
  });
});
