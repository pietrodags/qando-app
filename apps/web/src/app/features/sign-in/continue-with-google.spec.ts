import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { literalValues } from '../../../styles/token-usage';
import { Session } from '../../core/auth/session';
import { WholeNavigation } from '../../core/auth/whole-navigation';
import { Motion } from '../../shared/ui/motion';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { ContinueWithGoogle } from './continue-with-google';
import { installTestScreen } from '../../../test/media-queries';
import { installMotionClock } from '../../../test/motion-clock';
import buttonStyles from './continue-with-google.scss' with { loader: 'text' };

const start = { method: 'POST', url: '/api/auth/google' };
const atGoogle = 'https://accounts.google.com/o/oauth2/v2/auth?state=a';

@Component({
  imports: [ContinueWithGoogle],
  template: `<app-continue-with-google
    [returnTo]="returnTo()"
    [connectionRequest]="connectionRequest()"
    >o</app-continue-with-google
  >`,
})
class Page {
  readonly returnTo = signal('/my-events');
  readonly connectionRequest = signal<string | undefined>(undefined);
}

describe('ContinueWithGoogle', () => {
  let fixture: ComponentFixture<Page>;
  let httpTesting: HttpTestingController;
  let opened: string[];
  let reloaded: number;
  let shown: Element[];

  beforeEach(() => {
    vi.useFakeTimers();
    opened = [];
    reloaded = 0;
    shown = [];
    Element.prototype.scrollIntoView = function (this: Element, options) {
      expect(options).toEqual({ block: 'center' });
      shown.push(this);
    };
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: WholeNavigation,
          useValue: { open: (to: string) => opened.push(to), reload: () => reloaded++ },
        },
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    vi.useRealTimers();
    sessionStorage.clear();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  async function pass(ms = 0): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.inject(ApplicationRef).tick();
    fixture.detectChanges();
  }

  async function openAt(address: string, state: unknown = null): Promise<void> {
    TestBed.inject(Location).replaceState(address, '', state);
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(null);
    fixture = TestBed.createComponent(Page);
    await pass();
  }

  const element = () => fixture.nativeElement as HTMLElement;

  function button(): HTMLButtonElement {
    const found = element().querySelector('button');
    if (!found) throw new Error('No button');
    return found;
  }

  async function press(): Promise<void> {
    button().click();
    await pass();
  }

  const alerts = () =>
    Array.from(element().querySelectorAll('[role="alert"]'), (alert) =>
      alert.textContent.trim().replace(/\s+/g, ' '),
    );

  const notice = () => element().querySelector('.notice');

  it('styles itself only with design tokens', () => {
    expect(literalValues(buttonStyles)).toEqual([]);
  });

  it("is a button of Google's look, with the page's words between it and what follows", async () => {
    await openAt('/sign-in');

    expect(button().textContent.trim()).toBe('Continuar con Google');
    expect(button().type).toBe('button');
    expect(button().querySelector('img')?.getAttribute('src')).toBe('/google-g.png');
    expect(button().querySelector('img')?.getAttribute('alt')).toBe('');
    expect(element().querySelector('.or')?.textContent.trim()).toBe('o');
    expect(alerts()).toEqual([]);
    expect(document.activeElement).toBe(document.body);
    expect(shown).toEqual([]);
  });

  it('goes to Google from the page it is on, to go on at the one it is given', async () => {
    await openAt('/sign-in?returnTo=%2Fvote%2Fk3Jd9');

    await press();
    const asked = httpTesting.expectOne(start);
    expect(asked.request.body).toEqual({
      from: '/sign-in?returnTo=%2Fvote%2Fk3Jd9',
      returnTo: '/my-events',
      connectionRequest: undefined,
    });
    expect(opened).toEqual([]);
    asked.flush({ continueTo: atGoogle });
    await pass();

    expect(opened).toEqual([atGoogle]);
    expect(alerts()).toEqual([]);
  });

  it("goes with the request to connect that opened the page, and the page's address as it is", async () => {
    await openAt('/sign-in?client_id=c&sig=a%2Bb%2Fc%3D');
    fixture.componentInstance.connectionRequest.set('client_id=c&sig=a%2Bb%2Fc%3D');
    await pass();

    await press();
    const asked = httpTesting.expectOne(start);
    expect(asked.request.body).toMatchObject({
      from: '/sign-in?client_id=c&sig=a%2Bb%2Fc%3D',
      connectionRequest: 'client_id=c&sig=a%2Bb%2Fc%3D',
    });
    asked.flush({ continueTo: atGoogle });
    await pass();
  });

  it("tells the browser's other tabs as it leaves", async () => {
    const otherTab = new BroadcastChannel('qando.session');
    const told: unknown[] = [];
    otherTab.onmessage = ({ data }: MessageEvent<unknown>) => told.push(data);
    onTestFinished(() => {
      otherTab.close();
    });
    await openAt('/sign-in');

    await press();
    httpTesting.expectOne(start).flush({ continueTo: atGoogle });

    await vi.waitFor(() => {
      expect(told).toEqual(['signing-in']);
    });
  });

  it('stays in qando when its page is left before the API answers', async () => {
    await openAt('/sign-in');
    await press();
    const asked = httpTesting.expectOne(start);

    fixture.destroy();
    asked.flush({ continueTo: atGoogle });
    await vi.advanceTimersByTimeAsync(0);

    expect(opened).toEqual([]);
  });

  describe('while the browser leaves', () => {
    async function leave(): Promise<void> {
      await openAt('/sign-in');
      await press();
      httpTesting.expectOne(start).flush({ continueTo: atGoogle });
      await pass();
    }

    function comeBack(persisted: boolean): void {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
    }

    it('is off from the press on, keeping the focus, and another press asks nothing', async () => {
      await openAt('/sign-in');
      expect(button().getAttribute('aria-disabled')).toBeNull();
      button().focus();

      await press();
      expect(button().getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(button());
      await press();
      httpTesting.expectOne(start).flush({ continueTo: atGoogle });
      await pass();
      await press();

      httpTesting.expectNone(start);
      expect(opened).toEqual([atGoogle]);
      expect(button().getAttribute('aria-disabled')).toBe('true');
    });

    it('loads the page again when the browser goes back to it as it was left', async () => {
      await leave();

      comeBack(true);

      expect(reloaded).toBe(1);
    });

    it('stays off as the page itself has just been shown for the first time', async () => {
      await leave();

      comeBack(false);
      await pass();

      expect(reloaded).toBe(0);
      expect(button().getAttribute('aria-disabled')).toBe('true');
    });

    it('can be pressed again after 10 seconds, when the browser did not leave after all', async () => {
      await leave();

      await pass(9_999);
      expect(button().getAttribute('aria-disabled')).toBe('true');
      await pass(1);

      expect(button().getAttribute('aria-disabled')).toBeNull();
    });

    it('waits for nothing once the page is gone', async () => {
      await leave();
      const waiting = vi.getTimerCount();

      fixture.destroy();

      expect(vi.getTimerCount()).toBe(waiting - 1);
    });
  });

  describe('when it cannot start', () => {
    async function fail(status = 500, headers: Record<string, string> = {}): Promise<void> {
      const code = status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR';
      httpTesting
        .expectOne(start)
        .flush(
          { error: { code, message: 'x', details: [] } },
          { status, statusText: 'x', headers },
        );
      await pass();
    }

    it('says so under the button, which can be pressed again', async () => {
      await openAt('/sign-in');
      await press();
      await fail();

      expect(alerts()).toEqual([
        'No hemos podido entrar con Google. Inténtalo de nuevo o usa tu email.',
      ]);
      expect(opened).toEqual([]);
      expect(button().getAttribute('aria-disabled')).toBeNull();

      await press();
      expect(alerts()).toEqual([]);
      httpTesting.expectOne(start).flush({ continueTo: atGoogle });
      await pass();
      expect(opened).toEqual([atGoogle]);
    });

    it('waits as long as the API asks after too many, asking nothing meanwhile', async () => {
      await openAt('/sign-in');
      await press();
      await fail(429, { 'Retry-After': '120' });

      expect(alerts()).toEqual([
        'Hay demasiadas visitas desde tu red en este momento. Podrás probar de nuevo en 2 min.',
      ]);
      expect(button().getAttribute('aria-disabled')).toBe('true');
      await press();
      httpTesting.expectNone(start);

      await pass(120_000);
      expect(alerts()).toEqual([]);
      expect(button().getAttribute('aria-disabled')).toBeNull();
    });
  });

  describe('back from Google', () => {
    it.each([
      [
        'google-sign-in-failed',
        'No hemos podido entrar con Google. Inténtalo de nuevo o usa tu email.',
      ],
      [
        'google-email-not-vouched',
        'Google no puede confirmar que este email sea tuyo. Escríbelo abajo y te enviamos un código.',
      ],
    ])(
      'says what #%s means, in sight and with the focus on what it says',
      async (fragment, said) => {
        await openAt(`/sign-in?returnTo=%2Fnew#${fragment}`);

        expect(alerts()).toEqual([said]);
        expect(document.activeElement).toBe(notice());
        expect(shown).toEqual([notice()]);
      },
    );

    it("says it once: the fragment leaves the address, which keeps the rest and the entry's state", async () => {
      await openAt('/sign-in?sig=a%2Bb#google-sign-in-failed', { pageEntry: 'one' });

      const location = TestBed.inject(Location);
      expect(location.path(true)).toBe('/sign-in?sig=a%2Bb');
      expect(location.getState()).toEqual({ pageEntry: 'one' });
    });

    it('leaves any other fragment alone, and says nothing', async () => {
      await openAt('/new#part');

      expect(TestBed.inject(Location).path(true)).toBe('/new#part');
      expect(alerts()).toEqual([]);
      expect(document.activeElement).toBe(document.body);
    });

    it('keeps its words while the notice folds away', async () => {
      installTestScreen();
      const clock = installMotionClock();
      onTestFinished(() => {
        clock.uninstall();
      });
      await TestBed.inject(Motion).load();
      await openAt('/sign-in#google-email-not-vouched');

      await press();
      clock.advance(200);
      await pass();

      expect(alerts()).toEqual([
        'Google no puede confirmar que este email sea tuyo. Escríbelo abajo y te enviamos un código.',
      ]);
      httpTesting.expectOne(start).flush({ continueTo: atGoogle });
      await pass();
    });

    it('says another failure in its own words after an email Google did not answer for', async () => {
      await openAt('/sign-in#google-email-not-vouched');

      await press();
      expect(alerts()).toEqual([]);
      httpTesting
        .expectOne(start)
        .flush('down', { status: 500, statusText: 'Internal Server Error' });
      await pass();

      expect(alerts()).toEqual([
        'No hemos podido entrar con Google. Inténtalo de nuevo o usa tu email.',
      ]);
    });
  });
});
