import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { signedInMark } from '@qando/contracts/auth';
import { type ManagedEvent } from '@qando/contracts/management';
import { type PublicEvent } from '@qando/contracts/public-events';
import { ManagementTokens } from '../../core/auth/management-tokens';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { MyVotes } from '../vote/my-votes';
import { VotePage } from '../vote/vote-page';
import { VotingLinkPage } from './voting-link-page';

const SESSION = '/api/auth/session';
const MANAGED = '/api/events/k3Jd9';
const pietro = { name: 'Pietro', email: 'pietro@example.com' };
const NO_VOTE = 'No encontramos ningún voto con este enlace.';
const laura = { name: 'Laura', email: 'laura@example.com' };

@Component({ template: '' })
class Blank {}

const cena: ManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [
    {
      id: '6f1c2a0e-0000-4000-8000-000000000001',
      dates: { kind: 'single', date: '2026-07-10' },
      time: null,
    },
  ],
  confirmedOption: null,
  voterIdentity: 'verified',
  voters: 0,
  organizerVote: null,
  recommendedOptionIds: [],
  participationId: 'k3Jd9',
  resultsId: 'Qw7p2aB2cD4eF6gH8iJ0kL',
  emails: [],
};

const cenaPublic: PublicEvent = {
  title: cena.title,
  organizerName: 'Pietro',
  note: null,
  deadline: cena.deadline,
  timeZone: cena.timeZone,
  voterIdentity: 'named',
  state: 'open',
  options: cena.options,
  confirmedOption: null,
};

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

function mark(signedIn: boolean): void {
  document.cookie = `${signedInMark}=${signedIn ? 'a' : '; max-age=0'}; path=/`;
}

describe('VotingLinkPage', () => {
  let httpTesting: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mark(true);
    installTestScreen();
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'vote/:eventId', component: VotingLinkPage },
            { path: '**', component: Blank },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    mark(false);
    localStorage.clear();
    sessionStorage.clear();
  });

  async function opened(): Promise<void> {
    harness = await RouterTestingHarness.create('/vote/k3Jd9');
    harness.detectChanges();
  }

  async function stable(): Promise<void> {
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
  }

  async function session(account: object | null): Promise<void> {
    httpTesting.expectOne(SESSION).flush(account);
    await stable();
  }

  async function managed(body: object, status = 200): Promise<void> {
    httpTesting.expectOne(MANAGED).flush(body, { status, statusText: 'Answered' });
    await stable();
  }

  const notTheirs = () =>
    managed({ error: { code: 'FORBIDDEN', message: 'No.', details: [] } }, 403);

  function shown(selector: string): Element | null {
    return (harness.fixture.nativeElement as HTMLElement).querySelector(selector);
  }

  function votePage(): VotePage {
    return harness.fixture.debugElement.query(By.directive(VotePage)).componentInstance as VotePage;
  }

  function shows(): string[] {
    return ['app-loading-state', 'app-error-state', 'app-vote-page', 'app-organizer-vote'].filter(
      (selector) => shown(`app-voting-link-page > ${selector}, main > ${selector}`) !== null,
    );
  }

  it('shows the voting page at once in a browser that is not signed in, asking nothing', async () => {
    mark(false);
    await opened();
    expect(shows()).toContain('app-vote-page');

    await session(null);
    expect(shows()).toContain('app-vote-page');
    httpTesting.expectNone(MANAGED);
  });

  it('waits to know whose the event is while a session may be open', async () => {
    await opened();
    expect(shows()).toEqual(['app-loading-state']);

    await session(pietro);
    expect(shows()).toEqual(['app-loading-state']);
  });

  it('shows the voting page once the session is found ended', async () => {
    await opened();
    await session(null);

    expect(shows()).toContain('app-vote-page');
    httpTesting.expectNone(MANAGED);
  });

  it('shows the organizer their own vote, asked by the session alone', async () => {
    TestBed.inject(ManagementTokens).claim('k3Jd9', 'Zx81aB2cD4eF6gH8iJ0kLm');
    await opened();
    await session(pietro);
    const asked = httpTesting.expectOne(MANAGED);
    expect(asked.request.headers.has('x-management-token')).toBe(false);
    asked.flush(cena);
    await stable();

    expect(shows()).toEqual(['app-organizer-vote']);
    expect(shown('h1')?.textContent).toBe('Cena de verano');
    expect(TestBed.inject(Router).url).toBe('/vote/k3Jd9');
  });

  it('leads from it to the event’s management', async () => {
    await opened();
    await session(pietro);
    await managed(cena);

    (shown('[aria-label="Volver a la gestión"]') as HTMLElement).click();
    await stable();

    expect(TestBed.inject(Router).url).toBe('/manage/k3Jd9');
  });

  it('shows the voting page to whoever does not own the event', async () => {
    await opened();
    await session(laura);
    await notTheirs();

    expect(shows()).toContain('app-vote-page');
  });

  it.each(['closed', 'confirmed'])(
    'shows the organizer what everybody sees once %s',
    async (state) => {
      await opened();
      await session(pietro);
      await managed({ ...cena, state });

      expect(shows()).toContain('app-vote-page');
    },
  );

  it('shows the vote of a private link, whoever is signed in', async () => {
    TestBed.inject(MyVotes).claim('k3Jd9', 'ownownownownownownowno');
    await opened();
    expect(shows()).toContain('app-vote-page');

    await session(pietro);
    httpTesting.expectNone(MANAGED);
    expect(shows()).toContain('app-vote-page');
  });

  describe('from a private link', () => {
    async function openedLink(
      account: object,
      status: number,
      held: object | null = null,
    ): Promise<void> {
      TestBed.inject(MyVotes).claim('k3Jd9', 'ownownownownownownowno');
      await opened();
      await session(account);
      httpTesting.expectNone(MANAGED);
      await mine(status, held);
    }

    async function mine(status: number, held: object | null = null): Promise<void> {
      httpTesting
        .expectOne('/api/public/events/k3Jd9/participations/mine')
        .flush(held, { status, statusText: 'Answered' });
      await stable();
    }

    it('of somebody on the event’s list who has not voted, shows the organizer what they see', async () => {
      await openedLink(pietro, 200, { name: 'Ana', votes: null });
      httpTesting
        .expectOne('/api/public/events/k3Jd9')
        .flush({ ...cenaPublic, hasVoterList: true });
      await stable();

      expect(shown('app-vote-page')?.textContent).toContain('Votas como Ana');
      httpTesting.expectNone(MANAGED);
    });

    it('that holds no vote, gives the organizer their own and says so', async () => {
      await openedLink(pietro, 403);
      expect(shows()).toEqual(['app-loading-state']);

      await managed(cena);

      expect(shows()).toContain('app-organizer-vote');
      expect(shown('app-organizer-vote')?.textContent).toContain(NO_VOTE);
    });

    it('that holds no vote, says nothing of it once the voting link of another event opens', async () => {
      await openedLink(pietro, 403);
      await managed(cena);

      await harness.navigateByUrl('/vote/other');
      httpTesting
        .expectOne('/api/events/other')
        .flush({ ...cena, participationId: 'other', title: 'Comida' });
      await stable();

      expect(shown('app-organizer-vote')?.textContent).toContain('Comida');
      expect(shown('app-organizer-vote')?.textContent).not.toContain(NO_VOTE);
    });

    it('that holds no vote, offers to try again when the organizer cannot be told', async () => {
      await openedLink(pietro, 403);
      await managed({}, 500);

      expect(shows()).toEqual(['app-error-state']);
    });

    it('that holds no vote, gives another account the voting page', async () => {
      await openedLink(laura, 403);
      await notTheirs();

      expect(shows()).toContain('app-vote-page');
    });

    it('that could not be read, lets nobody vote, not even the organizer, until it is', async () => {
      await openedLink(pietro, 500);
      httpTesting.expectNone(MANAGED);
      httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaPublic);
      await stable();
      expect(shown('app-vote-page app-error-state')).not.toBeNull();
      expect(shown('app-step-stack')).toBeNull();

      shown('app-vote-page app-error-state button')?.dispatchEvent(new Event('click'));
      await stable();
      await mine(403);
      await managed(cena);

      expect(shown('app-organizer-vote')?.textContent).toContain(NO_VOTE);
    });
  });

  it.each([
    ['with their vote', { july10: 'available' }, true],
    ['with none', null, false],
  ])('tells the voting page whether the organizer had voted once closed, %s', async (...row) => {
    const [, organizerVote, voted] = row;
    await opened();
    await session(pietro);
    await managed({ ...cena, state: 'closed', organizerVote });

    expect(votePage().organizerVoted()).toBe(voted);
  });

  it('gives the voting page back as the organizer signs out from the menu', async () => {
    await opened();
    await session(pietro);
    await managed(cena);

    const asked = TestBed.inject(SignOut).askFromMenu();
    httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
    await asked;
    await stable();

    expect(shows()).toContain('app-vote-page');
    expect(TestBed.inject(Router).url).toBe('/vote/k3Jd9');
    expect(votePage().signedOut()).toBe(true);
  });

  it.each([
    ['leaves the organizer’s vote to the session of the event’s owner', true],
    ['leaves it in the browser with another account signed in', false],
  ])('%s', async (_what, owner) => {
    localStorage.setItem('qando.voteToken.k3Jd9', 'heldheldheldheldheldhe');
    const mine = '/api/public/events/k3Jd9/participations/mine';
    const vote = { name: 'Pietro', votes: {}, byOrganizer: true };
    await opened();
    await session(owner ? pietro : laura);
    await (owner ? managed({ ...cena, state: 'closed' }) : notTheirs());
    httpTesting.expectOne(mine).flush(vote);
    await stable();

    const stored = TestBed.inject(MyVotes).stored('k3Jd9');
    httpTesting.expectOne(mine).flush(vote);

    await expect(stored).resolves.toMatchObject({ kind: owner ? 'none' : 'voted' });
  });

  it('asks once for the event of the organizer who had voted from this browser', async () => {
    localStorage.setItem('qando.voteToken.k3Jd9', 'heldheldheldheldheldhe');
    await opened();
    await session(pietro);
    await managed({ ...cena, voterIdentity: 'named' });

    httpTesting.expectNone(MANAGED);
    httpTesting
      .expectOne('/api/public/events/k3Jd9/participations/mine')
      .flush({ name: 'Pietro', votes: {} });
    await stable();
    expect(shows()).toContain('app-organizer-vote');
  });

  it('tells the voting page of no account signed out where there was none', async () => {
    mark(false);
    await opened();
    await session(null);

    expect(votePage().signedOut()).toBe(false);
  });

  it.each([
    ['takes the focus the menu loses', false, 'app-voting-link-page'],
    ['leaves the focus where the person put it', true, 'button.elsewhere'],
  ])('as the organizer signs out, %s', async (_what, moved, focused) => {
    await opened();
    await session(pietro);
    await managed(cena);
    const elsewhere = document.createElement('button');
    elsewhere.className = 'elsewhere';
    document.body.append(elsewhere);

    const asked = TestBed.inject(SignOut).askFromMenu();
    if (moved) elsewhere.focus();
    httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
    await asked;
    await stable();

    const [active, expected] = [document.activeElement, document.querySelector(focused)];
    elsewhere.remove();
    expect(active).toBe(expected);
  });

  it('keeps the voting page while it asks about another account', async () => {
    await opened();
    await session(null);
    const page = shown('app-vote-page');

    void TestBed.inject(Session).refresh();
    await session(laura);
    expect(shown('app-vote-page')).toBe(page);

    await notTheirs();
    expect(shown('app-vote-page')).toBe(page);
  });

  it('keeps the voting page when the question about another account fails', async () => {
    await opened();
    await session(null);

    void TestBed.inject(Session).refresh();
    await session(laura);
    await managed({}, 500);

    expect(shows()).toContain('app-vote-page');
  });

  it('asks again for another event', async () => {
    await opened();
    await session(pietro);
    await notTheirs();

    await harness.navigateByUrl('/vote/other');
    await stable();
    expect(shows()).toEqual(['app-loading-state']);
    httpTesting.expectOne('/api/events/other').flush({ ...cena, participationId: 'other' });
    await stable();

    expect(shows()).toEqual(['app-organizer-vote']);
  });

  it('offers to try again when nobody can say whose the event is', async () => {
    await opened();
    await session(pietro);
    await managed({}, 500);
    expect(shows()).toEqual(['app-error-state']);

    (shown('app-error-state button') as HTMLElement).click();
    harness.detectChanges();
    await managed(cena);

    expect(shows()).toEqual(['app-organizer-vote']);
  });
});
