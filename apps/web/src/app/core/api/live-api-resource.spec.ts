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
    vi.useRealTimers();
  });

  function readResults(resultsId = signal('Qw7p2')) {
    const live = runInInjectionContext(page, () =>
      liveApiResource(resultsEndpoint, () => ({ resultsId: resultsId() }), EVERY),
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
  async function shown() {
    const live = readResults();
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

  describe('a read again that fails on the way keeps the results shown, and the next turn tries again', () => {
    const failures: [string, (request: TestRequest) => void][] = [
      ['no answer', (request) => request.error(new ProgressEvent('error'))],
      [
        'a server error',
        (request) => request.flush(null, { status: 503, statusText: 'Service Unavailable' }),
      ],
      ['an answer outside the contract', (request) => request.flush({ voters: 'many' })],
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

  it('after too many requests, keeps the results and waits the seconds the API asked', async () => {
    const live = await shown();

    await wait(EVERY);
    read().flush(
      { error: { code: 'RATE_LIMITED', message: 'Too many requests', details: [] } },
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: new HttpHeaders({ 'Retry-After': '30' }),
      },
    );
    await settle();
    expect(live.value()).toEqual(results(1));

    sight('visible');
    await wait(30_000 - 1);
    httpTesting.expectNone('/api/results/Qw7p2');
    await wait(1);
    read().flush(results(2));
    await settle();
    expect(live.value()).toEqual(results(2));
  });

  it('shows a refusal of the link as on arrival, and reads nothing more', async () => {
    const live = await shown();

    await wait(EVERY);
    read().flush(
      {
        error: {
          code: 'EVENT_CANCELLED',
          message: 'The event was cancelled',
          details: [],
          title: 'Cena de verano',
        },
      },
      { status: 410, statusText: 'Gone' },
    );
    await settle();

    expect(live.hasValue()).toBe(false);
    expect(live.error()).toMatchObject({ status: 410 });

    await wait(4 * EVERY);
    httpTesting.expectNone('/api/results/Qw7p2');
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

  it('stops reading once its page is gone', async () => {
    await shown();

    page.destroy();
    pageGone = true;
    await wait(4 * EVERY);
    sight('visible');

    httpTesting.expectNone('/api/results/Qw7p2');
  });
});
