import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { ListedVoter, MyVote, PublicEvent } from '@qando/contracts/public-events';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { MyVotes } from './my-votes';
import { VotePage } from './vote-page';
import { installTestScreen } from '../../../test/media-queries';

const optionId = '6f1c2a0e-0000-4000-8000-000000000001';

const withoutList: PublicEvent = {
  title: 'Cena de verano',
  organizerName: 'Pietro',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  voterIdentity: 'named',
  state: 'open',
  options: [{ id: optionId, dates: { kind: 'single', date: '2026-07-06' }, time: null }],
  confirmedOption: null,
};
const withList: PublicEvent = { ...withoutList, hasVoterList: true };

const token = 'gnBC8IUdhskzM84pbChyLw';
const eventUrl = '/api/public/events/k3Jd9';
const castUrl = `${eventUrl}/participations`;
const mine = `${castUrl}/mine`;

const ana: ListedVoter = { name: 'Ana', votes: null };
const anasVote: MyVote = { name: 'Ana', votes: { [optionId]: 'unavailable' } };

const notOnTheList = {
  error: { code: 'NOT_ON_THE_LIST', message: 'The token is of nobody on it', details: [] },
};
const forbidden = { status: 403, statusText: 'Forbidden' };

describe('VotePage of an event with a list of who votes', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    installTestScreen();
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [VotePage],
      providers: [
        provideI18n(),
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
      animationsEnabled: false,
    });
    httpTesting = TestBed.inject(HttpTestingController);
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(null);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  function element(fixture: ComponentFixture<VotePage>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(fixture: ComponentFixture<VotePage>): string {
    return element(fixture).textContent.replace(/\s+/g, ' ').trim();
  }

  function steps(fixture: ComponentFixture<VotePage>): Element | null {
    return element(fixture).querySelector('app-step-stack');
  }

  function button(fixture: ComponentFixture<VotePage>, name: RegExp): HTMLButtonElement {
    const found = Array.from(element(fixture).querySelectorAll('button')).find(({ textContent }) =>
      name.test(textContent),
    );
    if (found === undefined) throw new Error(`No button named ${String(name)}`);
    return found;
  }

  async function press(fixture: ComponentFixture<VotePage>, name: RegExp): Promise<void> {
    button(fixture, name).click();
    await settled(fixture);
  }

  async function settled(fixture: ComponentFixture<VotePage>): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  async function read(event: PublicEvent): Promise<ComponentFixture<VotePage>> {
    const fixture = TestBed.createComponent(VotePage);
    fixture.componentRef.setInput('eventId', 'k3Jd9');
    TestBed.tick();
    httpTesting.expectOne(eventUrl).flush(event);
    await new Promise((resolve) => setTimeout(resolve));
    return fixture;
  }

  async function opened(event: PublicEvent = withList): Promise<ComponentFixture<VotePage>> {
    const fixture = await read(event);
    await settled(fixture);
    return fixture;
  }

  async function openedByLink(
    holder: ListedVoter | MyVote | null,
    event: PublicEvent = withList,
  ): Promise<ComponentFixture<VotePage>> {
    TestBed.inject(MyVotes).claim('k3Jd9', token);
    const fixture = await read(event);
    const request = httpTesting.expectOne(mine);
    expect(request.request.headers.get('x-vote-token')).toBe(token);
    request.flush(holder, holder === null ? forbidden : {});
    await settled(fixture);
    return fixture;
  }

  async function typeName(fixture: ComponentFixture<VotePage>, name: string): Promise<void> {
    const field = element(fixture).querySelector('input');
    if (!field) throw new Error('No name field');
    field.value = name;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  it('lets whoever opens the link of their own vote, under their name there', async () => {
    const fixture = await openedByLink(ana);

    expect(text(fixture)).toContain('Votas como Ana');
    expect(element(fixture).querySelector('input')).toBeNull();

    await press(fixture, /Me adapto/);
    const request = httpTesting.expectOne(castUrl);
    expect(request.request.headers.get('x-vote-token')).toBe(token);
    expect(request.request.body).toEqual({ name: 'Ana', votes: { [optionId]: 'available' } });
    request.flush({ participationId: optionId }, { status: 201, statusText: 'Created' });
    await settled(fixture);

    expect(text(fixture)).toContain('Tu respuesta ha sido registrada correctamente.');
    expect(text(fixture)).toContain('Abre otra vez tu enlace');
    expect(element(fixture).querySelectorAll('app-vote-thanks a')).toHaveLength(0);
  });

  it('opens their vote again with their own link, to change it', async () => {
    const fixture = await openedByLink(anasVote);

    expect(text(fixture)).toContain('Ya has votado.');
    expect(text(fixture)).toContain('Votas como Ana');
    expect(element(fixture).querySelector('input')).toBeNull();

    await press(fixture, /Me adapto/);
    const request = httpTesting.expectOne(mine);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ name: 'Ana', votes: { [optionId]: 'available' } });
    request.flush({ name: 'Ana', votes: { [optionId]: 'available' } });
    await settled(fixture);

    expect(text(fixture)).toContain('Tu voto ha sido actualizado correctamente.');
    expect(text(fixture)).toContain('Abre otra vez tu enlace');
  });

  it('knows whoever opens their own link though the event was read before it had the list', async () => {
    const fixture = await openedByLink(ana, withoutList);

    expect(text(fixture)).toContain('Votas como Ana');
  });

  it('leaves the organizer’s own vote as in any other event', async () => {
    const fixture = await openedByLink({ ...anasVote, name: 'Pietro', byOrganizer: true });

    expect(element(fixture).querySelector('input')?.value).toBe('Pietro');

    await press(fixture, /Me adapto/);
    httpTesting.expectOne(mine).flush(anasVote);
    await settled(fixture);

    expect(element(fixture).querySelector('app-vote-thanks a')?.getAttribute('href')).toBe(
      `/vote/k3Jd9/my-vote#t=${token}`,
    );
  });

  it('votes for nobody from the participation link, and says so', async () => {
    const fixture = await opened();

    expect(steps(fixture)).toBeNull();
    expect(text(fixture)).toContain('Cena de verano');
    expect(text(fixture)).toContain('Para votar, abre tu enlace.');
  });

  it('goes to the home page as the session is ended from the menu: nothing is half done', async () => {
    await TestBed.inject(Router).navigateByUrl('/vote/k3Jd9');
    await opened();

    const signingOut = TestBed.inject(SignOut).askFromMenu();
    httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
    await signingOut;

    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('votes for nobody from a link of nobody on the list, and says so', async () => {
    const fixture = await openedByLink(null);

    expect(steps(fixture)).toBeNull();
    expect(text(fixture)).toContain('Este enlace no sirve para votar.');
  });

  it('still tells whoever opens the participation link that voting has ended', async () => {
    const fixture = await opened({ ...withList, state: 'closed' });

    expect(text(fixture)).toContain('Votación cerrada');
    expect(text(fixture)).not.toContain('abre tu enlace');
  });

  describe('while it cannot be read whose token the browser holds', () => {
    const failed = { status: 500, statusText: 'Error' };

    async function unread(event: PublicEvent): Promise<ComponentFixture<VotePage>> {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = await read(event);
      httpTesting.expectOne(mine).flush(null, failed);
      await settled(fixture);
      return fixture;
    }

    it('lets nobody vote, until trying again tells', async () => {
      const fixture = await unread(withList);

      expect(text(fixture)).toBe('No se ha podido cargar Reintentar');

      button(fixture, /Reintentar/).click();
      await new Promise((resolve) => setTimeout(resolve));
      httpTesting.expectOne(eventUrl).flush(withList);
      httpTesting.expectOne(mine).flush(ana);
      await settled(fixture);

      expect(text(fixture)).toContain('Votas como Ana');
    });

    it('lets nobody vote from a link of their own either', async () => {
      TestBed.inject(MyVotes).claim('k3Jd9', token);
      const fixture = await read(withList);
      httpTesting.expectOne(mine).flush(null, failed);
      await settled(fixture);

      expect(text(fixture)).toBe('No se ha podido cargar Reintentar');
    });

    describe('nor the event', () => {
      async function tryAgain(event: PublicEvent): Promise<ComponentFixture<VotePage>> {
        localStorage.setItem('qando.voteToken.k3Jd9', token);
        const fixture = TestBed.createComponent(VotePage);
        fixture.componentRef.setInput('eventId', 'k3Jd9');
        TestBed.tick();
        httpTesting.expectOne(eventUrl).flush(null, failed);
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(null, failed);
        await settled(fixture);
        expect(text(fixture)).toBe('No se ha podido cargar Reintentar');
        button(fixture, /Reintentar/).click();
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(eventUrl).flush(event);
        await new Promise((resolve) => setTimeout(resolve));
        fixture.detectChanges();
        return fixture;
      }

      it('knows whoever it is with one more try', async () => {
        const fixture = await tryAgain(withList);
        expect(text(fixture)).not.toContain('No se ha podido cargar');

        httpTesting.expectOne(mine).flush(ana);
        await settled(fixture);

        expect(text(fixture)).toContain('Votas como Ana');
      });

      it('tells whether the vote was registered as it says that voting has ended', async () => {
        const fixture = await tryAgain({ ...withoutList, state: 'closed' });
        expect(text(fixture)).toBe('Cargando…');

        httpTesting.expectOne(mine).flush(anasVote);
        await settled(fixture);

        expect(text(fixture)).toContain('Tu voto quedó registrado');
      });

      it('opens no step of an event without a list before it is known either', async () => {
        const fixture = await tryAgain(withoutList);
        expect(steps(fixture)).toBeNull();

        httpTesting.expectOne(mine).flush(anasVote);
        await settled(fixture);

        expect(text(fixture)).toContain('Ya has votado.');
      });
    });

    it('still tells that voting has ended', async () => {
      const fixture = await unread({ ...withList, state: 'closed' });

      expect(text(fixture)).toContain('Votación cerrada');
    });

    it('lets whoever votes in an event without a list go on', async () => {
      const fixture = await unread(withoutList);

      expect(steps(fixture)).not.toBeNull();
    });
  });

  describe('chosen while the page was open', () => {
    async function refused(): Promise<ComponentFixture<VotePage>> {
      const fixture = await opened(withoutList);
      await typeName(fixture, 'Luis');
      await press(fixture, /Me adapto/);
      httpTesting.expectOne(castUrl).flush(notOnTheList, forbidden);
      await settled(fixture);
      return fixture;
    }

    it('says that the vote was not sent, and votes for nobody from there', async () => {
      const fixture = await refused();

      expect(steps(fixture)).toBeNull();
      expect(text(fixture)).toContain('Tu voto no se ha enviado.');
      expect(text(fixture)).toContain('búscalo en los mensajes de Pietro');
      expect(document.activeElement).toBe(element(fixture).querySelector('.notice'));
    });

    it('sends whoever is no longer on the list for another link, not for the one they opened', async () => {
      const fixture = await openedByLink(ana);
      await press(fixture, /Me adapto/);
      httpTesting.expectOne(castUrl).flush(notOnTheList, forbidden);
      await settled(fixture);

      expect(steps(fixture)).toBeNull();
      expect(text(fixture)).toContain(
        'Tu voto no se ha enviado. Este enlace ya no sirve para votar: pídele otro a Pietro.',
      );
    });

    it('shows another event the route opens next, not the refusal of this one', async () => {
      const fixture = await refused();

      fixture.componentRef.setInput('eventId', 'm8Qz2');
      TestBed.tick();
      httpTesting.expectOne('/api/public/events/m8Qz2').flush({ ...withoutList, title: 'Pádel' });
      await settled(fixture);

      expect(steps(fixture)).not.toBeNull();
      expect(text(fixture)).toContain('Pádel');
    });
  });
});
