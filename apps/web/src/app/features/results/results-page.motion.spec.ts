import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Option } from '@qando/contracts/public-events';
import type { Results, ResultsOption } from '@qando/contracts/results';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { Motion } from '../../shared/ui/motion';
import { ResultsPage } from './results-page';

function day(date: string, n: number): Option {
  return {
    id: `6f1c2a0e-0000-4000-8000-00000000000${String(n)}`,
    dates: { kind: 'single', date },
    time: null,
  };
}

const july6 = day('2026-07-06', 1);
const july10 = day('2026-07-10', 2);
const july11 = day('2026-07-11', 3);
const july12 = day('2026-07-12', 4);

const names = { preferred: ['Luis'], available: ['Álvaro', 'Marta'], unavailable: [] };

function counted(
  option: Option,
  [preferred, available, unavailable]: [number, number, number],
): ResultsOption {
  return { option, preferred, available, unavailable, names };
}

const oneWinner: Results = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  final: false,
  outcome: 'one',
  voters: 3,
  attending: 3,
  notAttending: 0,
  winnersListed: true,
  winners: [counted(july10, [1, 2, 0])],
  alternatives: [],
  confirmedOption: null,
};

const noVotes: Results = {
  ...oneWinner,
  outcome: 'no-votes',
  voters: 0,
  attending: 0,
  winnersListed: false,
  winners: [],
};

const twoTied: Results = {
  ...oneWinner,
  outcome: 'two',
  voters: 4,
  winners: [counted(july10, [1, 2, 1]), counted(july11, [1, 2, 1])],
};

describe('The motion of the results page as the results are read again', () => {
  let clock: MotionClock;
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      // What leaves is held on the page by Angular's leave animations, off in tests by default.
      animationsEnabled: true,
      providers: [
        provideI18n(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    installTestScreen();
    vi.useFakeTimers();
    clock = installMotionClock();
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
  });

  afterEach(() => {
    clock.uninstall();
    vi.useRealTimers();
    httpTesting.verify();
  });

  async function opened(results: Results): Promise<ComponentFixture<ResultsPage>> {
    const fixture = TestBed.createComponent(ResultsPage);
    fixture.componentRef.setInput('resultsId', 'Qw7p2');
    TestBed.tick();
    httpTesting.expectOne('/api/results/Qw7p2').flush(results);
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    return fixture;
  }

  async function readAgain(
    fixture: ComponentFixture<ResultsPage>,
    results: Results,
  ): Promise<void> {
    await vi.advanceTimersByTimeAsync(5_000);
    TestBed.tick();
    httpTesting.expectOne('/api/results/Qw7p2').flush(results);
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
  }

  function all(fixture: ComponentFixture<ResultsPage>, selector: string): HTMLElement[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(selector)];
  }

  function one(fixture: ComponentFixture<ResultsPage>, selector: string): HTMLElement {
    const [found] = all(fixture, selector);
    if (found === undefined) throw new Error(`Nothing matches ${selector}`);
    return found;
  }

  // jsdom lays nothing out: what unfolds has no height to reach, only its start and its end.
  function unfolds(element: HTMLElement): void {
    expect(element.style.height).toBe('0px');
    clock.advance(200);
    expect(element.style.opacity).not.toBe('');
    clock.advance(200);
    expect(element.getAttribute('style') ?? '').toBe('');
  }

  it('unfolds the confirmed date when the organizer confirms it', async () => {
    const fixture = await opened(oneWinner);

    await readAgain(fixture, { ...oneWinner, confirmedOption: july10 });

    unfolds(one(fixture, '.confirmed'));
  });

  it('unfolds the chart with the first vote', async () => {
    const fixture = await opened(noVotes);

    await readAgain(fixture, oneWinner);

    unfolds(one(fixture, 'app-results-chart'));
  });

  it('unfolds a date that ties with the winner, and the hint to the attendee lists', async () => {
    const fixture = await opened(oneWinner);

    await readAgain(fixture, twoTied);

    const [, second] = all(fixture, '.winning-dates li');
    if (second === undefined) throw new Error('No second date');
    expect(one(fixture, '.tie-hint').style.height).toBe('0px');
    unfolds(second);
  });

  it('folds the winner’s attendee list as a tie forms', async () => {
    const fixture = await opened(oneWinner);
    const list = one(fixture, '.winner-names');

    await readAgain(fixture, twoTied);

    expect(list.isConnected).toBe(true);
    expect(list.inert).toBe(true);
    clock.advance(400);
    await vi.advanceTimersByTimeAsync(0);
    expect(list.isConnected).toBe(false);
  });

  it('folds the listed dates, as they were, once too many dates tie to list them', async () => {
    const fixture = await opened(twoTied);
    const listed = one(fixture, '.winners');

    await readAgain(fixture, {
      ...twoTied,
      outcome: 'several',
      winnersListed: false,
      winners: [...twoTied.winners, counted(july6, [1, 2, 1]), counted(july12, [1, 2, 1])],
    });

    expect(listed.inert).toBe(true);
    expect(listed.querySelectorAll('.winning-dates li')).toHaveLength(2);
  });

  it('unfolds the time zone as a date with a time joins the listed ones', async () => {
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const otherZone = browserZone === 'America/New_York' ? 'Asia/Tokyo' : 'America/New_York';
    const july11At21: Option = { ...july11, time: { kind: 'single', at: '21:00' } };
    const fixture = await opened({ ...oneWinner, timeZone: otherZone });

    await readAgain(fixture, {
      ...twoTied,
      timeZone: otherZone,
      winners: [counted(july10, [1, 2, 1]), counted(july11At21, [1, 2, 1])],
    });

    unfolds(one(fixture, '.zone'));
  });

  it('unfolds the title of the alternatives with the first of them', async () => {
    const fixture = await opened(oneWinner);

    await readAgain(fixture, {
      ...oneWinner,
      voters: 4,
      attending: 4,
      winners: [counted(july10, [2, 2, 0])],
      alternatives: [counted(july11, [1, 3, 0])],
    });

    unfolds(one(fixture, '.alternatives-title'));
  });

  it('unfolds the bar of a date that comes into the chart', async () => {
    const fixture = await opened(oneWinner);

    await readAgain(fixture, {
      ...oneWinner,
      voters: 4,
      attending: 4,
      winners: [counted(july10, [2, 2, 0])],
      alternatives: [counted(july11, [1, 3, 0])],
    });

    const [, coming] = all(fixture, 'app-results-chart section.option');
    if (coming === undefined) throw new Error('No second bar');
    unfolds(coming);
  });

  it('moves nothing when a reading changes nothing', async () => {
    const fixture = await opened(twoTied);

    await readAgain(fixture, twoTied);

    expect(all(fixture, '.card [style*="height"]')).toEqual([]);
  });
});
