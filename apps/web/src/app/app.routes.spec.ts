import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { installTestScreen } from '../test/media-queries';
import { installResizeObserver } from '../test/resize-observer';
import { appRoutes } from './app.routes';
import { provideI18n } from './core/i18n/provide-i18n';
import { StepStackPlayground } from './dev/step-stack-playground';
import { ConnectPage } from './features/connect/connect-page';
import { CreatePage } from './features/create/create-page';
import { LandingPage } from './features/landing/landing-page';
import { ManagePage } from './features/manage/manage-page';
import { OptionsEditor } from './features/manage/options-editor';
import { NotFoundPage } from './features/not-found/not-found-page';
import { MyVotes } from './features/vote/my-votes';
import { ResultsPage } from './features/results/results-page';
import { OrganizerVotePage } from './features/organizer-vote/organizer-vote-page';
import { VotingLinkPage } from './features/organizer-vote/voting-link-page';

describe('appRoutes', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideRouter(appRoutes(), withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  function heading(): string | undefined {
    return harness.routeNativeElement?.querySelector('h1')?.textContent.trim();
  }

  it('opens the event wizard at its own address', async () => {
    await harness.navigateByUrl('/new', CreatePage);

    expect(TestBed.inject(Router).url).toBe('/new');
    expect(TestBed.inject(Title).getTitle()).toBe('qando');
  });

  describe('the home page', () => {
    beforeEach(() => {
      installTestScreen({ '(prefers-reduced-motion: reduce)': true });
      const observer = installResizeObserver();
      onTestFinished(() => {
        vi.restoreAllMocks();
        observer.uninstall();
      });
    });

    it('is the landing, with a header and a background of its own', async () => {
      await harness.navigateByUrl('/', LandingPage);

      expect(heading()).toBe('¿Cuándo quedamos?');
      expect(TestBed.inject(Title).getTitle()).toBe('qando');
      expect(TestBed.inject(Router).routerState.snapshot.root.firstChild?.data).toEqual({
        ownFrame: true,
      });
    });

    it('stays the landing for a browser that signs in meanwhile, in another tab', async () => {
      await harness.navigateByUrl('/', LandingPage);
      vi.spyOn(document, 'cookie', 'get').mockReturnValue('qando.signed_in=1');

      await harness.navigateByUrl('/#ia', LandingPage);

      expect(TestBed.inject(Router).url).toBe('/#ia');
    });

    it('leads a browser that signed in since it left the landing to the event wizard', async () => {
      await harness.navigateByUrl('/', LandingPage);
      await harness.navigateByUrl('/privacy');
      vi.spyOn(document, 'cookie', 'get').mockReturnValue('qando.signed_in=1');

      await harness.navigateByUrl('/', CreatePage);

      expect(TestBed.inject(Router).url).toBe('/new');
    });

    it('leads a signed-in browser to the event wizard', async () => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue('qando.signed_in=1');

      await harness.navigateByUrl('/', CreatePage);

      expect(TestBed.inject(Router).url).toBe('/new');
    });
  });

  it('opens the step motion playground in development', async () => {
    await harness.navigateByUrl('/dev/step-stack', StepStackPlayground);

    expect(harness.routeNativeElement?.querySelector('app-step-stack')).not.toBeNull();
  });

  it('opens the organizer’s own vote of an event', async () => {
    await harness.navigateByUrl('/manage/k3Jd9/vote', OrganizerVotePage);

    expect(TestBed.inject(Title).getTitle()).toBe('Votar | qando');
  });

  it('opens the voting page on the event of the participation link', async () => {
    await harness.navigateByUrl('/vote/k3Jd9', VotingLinkPage);
    harness.detectChanges();

    TestBed.inject(HttpTestingController).expectOne('/api/public/events/k3Jd9');
    expect(TestBed.inject(Title).getTitle()).toBe('Votar | qando');
  });

  it("takes the private link's token and opens the voting page without it in the address", async () => {
    localStorage.clear();

    await harness.navigateByUrl('/vote/k3Jd9/my-vote#t=gnBC8IUdhskzM84pbChyLw', VotingLinkPage);
    harness.detectChanges();

    expect(TestBed.inject(Router).url).toBe('/vote/k3Jd9');
    const read = TestBed.inject(HttpTestingController).expectOne(
      '/api/public/events/k3Jd9/participations/mine',
    );
    expect(read.request.headers.get('x-vote-token')).toBe('gnBC8IUdhskzM84pbChyLw');
    expect(TestBed.inject(Title).getTitle()).toBe('Votar | qando');
    localStorage.clear();
  });

  it('opens the results page on the results of the results link', async () => {
    await harness.navigateByUrl('/results/Qw7p2', ResultsPage);

    TestBed.inject(HttpTestingController).expectOne('/api/results/Qw7p2');
    expect(TestBed.inject(Title).getTitle()).toBe('Resultados | qando');
  });

  it('opens the management page on the event of the management link', async () => {
    localStorage.clear();

    await harness.navigateByUrl('/manage/k3Jd9', ManagePage);

    const read = TestBed.inject(HttpTestingController).expectOne('/api/events/k3Jd9');
    expect(read.request.headers.has('x-management-token')).toBe(false);
    expect(TestBed.inject(Title).getTitle()).toBe('Gestionar | qando');
  });

  it("takes the management link's token and opens the page without it in the address", async () => {
    localStorage.clear();

    await harness.navigateByUrl('/manage/k3Jd9#t=Zx81aB2cD4eF6gH8iJ0kLm', ManagePage);

    expect(TestBed.inject(Router).url).toBe('/manage/k3Jd9');
    const read = TestBed.inject(HttpTestingController).expectOne('/api/events/k3Jd9');
    expect(read.request.headers.get('x-management-token')).toBe('Zx81aB2cD4eF6gH8iJ0kLm');
    expect(TestBed.inject(Title).getTitle()).toBe('Gestionar | qando');
    localStorage.clear();
  });

  it('takes a management link opened over the same event’s page, as when pasted in its tab', async () => {
    localStorage.clear();
    await harness.navigateByUrl('/manage/k3Jd9', ManagePage);
    const http = TestBed.inject(HttpTestingController);
    http
      .expectOne('/api/events/k3Jd9')
      .flush(
        { error: { code: 'UNAUTHENTICATED', message: 'x', details: [] } },
        { status: 401, statusText: 'x' },
      );

    await harness.navigateByUrl('/manage/k3Jd9#t=Zx81aB2cD4eF6gH8iJ0kLm', ManagePage);
    TestBed.tick();

    expect(TestBed.inject(Router).url).toBe('/manage/k3Jd9');
    const read = http.expectOne('/api/events/k3Jd9');
    expect(read.request.headers.get('x-management-token')).toBe('Zx81aB2cD4eF6gH8iJ0kLm');
    localStorage.clear();
  });

  it('opens the voting page from a private link that lost its token', async () => {
    await harness.navigateByUrl('/vote/k3Jd9/my-vote', VotingLinkPage);

    expect(TestBed.inject(Router).url).toBe('/vote/k3Jd9');
    await expect(TestBed.inject(MyVotes).stored('k3Jd9')).resolves.toEqual({
      kind: 'unknownLink',
    });
  });

  it.each([
    ['/sign-in', 'Entrar'],
    ['/privacy', 'Privacidad y condiciones'],
    ['/assistants', 'qando en tu IA'],
  ])('resolves %s to its own page', async (url, title) => {
    await harness.navigateByUrl(url);

    expect(heading()).toBe(title);
    expect(TestBed.inject(Title).getTitle()).toBe(`${title} | qando`);
  });

  it('opens the consent page at /connect, which says a request is missing without one', async () => {
    await harness.navigateByUrl('/connect', ConnectPage);

    expect(heading()).toBe('Esta solicitud ha caducado');
    expect(TestBed.inject(Title).getTitle()).toBe('Conectar una aplicación | qando');
  });

  it("opens the editor of an event's options, which reads the event", async () => {
    await harness.navigateByUrl('/manage/k3Jd9/options', OptionsEditor);

    expect(TestBed.inject(Title).getTitle()).toBe('Editar opciones | qando');
    TestBed.inject(HttpTestingController).expectOne('/api/events/k3Jd9');
  });

  describe('the private pages', () => {
    async function open(url: string, account: { name: string; email: string } | null) {
      const opened = harness.navigateByUrl(url);
      // The guard asks once the navigation has started.
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.inject(HttpTestingController).expectOne('/api/auth/session').flush(account);
      await opened;
    }

    it("opens /my-events for an account signed in, with the account's events", async () => {
      await open('/my-events', { name: 'Ana', email: 'ana@example.com' });
      TestBed.inject(HttpTestingController).expectOne('/api/me/events').flush([]);
      await harness.fixture.whenStable();

      expect(heading()).toBe('Mis eventos');
      expect(TestBed.inject(Title).getTitle()).toBe('Mis eventos | qando');
    });

    it("opens /connected-apps for an account signed in, with the account's applications", async () => {
      await open('/connected-apps', { name: 'Ana', email: 'ana@example.com' });
      TestBed.inject(HttpTestingController).expectOne('/api/me/connected-apps').flush([]);
      await harness.fixture.whenStable();

      expect(heading()).toBe('Apps conectadas');
      expect(TestBed.inject(Title).getTitle()).toBe('Apps conectadas | qando');
    });

    it.each([
      ['/my-events', '/sign-in?returnTo=%2Fmy-events'],
      ['/connected-apps', '/sign-in?returnTo=%2Fconnected-apps'],
    ])('ask a visitor without a session to sign in before %s', async (url, signIn) => {
      await open(url, null);

      expect(TestBed.inject(Router).url).toBe(signIn);
      expect(heading()).toBe('Entrar');
    });
  });

  it.each(['/nope', '/vote', '/vote/k3Jd9/extra', '/participante/k3Jd9'])(
    'shows the not-found page for %s',
    async (url) => {
      await harness.navigateByUrl(url, NotFoundPage);

      expect(heading()).toBe('Página no encontrada');
      expect(TestBed.inject(Title).getTitle()).toBe('Página no encontrada | qando');
    },
  );
});
