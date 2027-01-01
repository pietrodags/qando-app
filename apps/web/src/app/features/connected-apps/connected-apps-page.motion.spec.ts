import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ConnectedApplication } from '@qando/contracts/auth';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { ConnectedAppsPage } from './connected-apps-page';

const claude: ConnectedApplication = {
  id: 'Yk3s9QzX2b7Lm4Np8Rt1Vw6Hc5Jd0Fa2',
  name: 'Claude',
  host: 'claude.ai',
  connectedAt: '2026-11-24T12:00:00.000Z',
};

const chatgpt: ConnectedApplication = {
  id: 'Pq8r2StU4vW6xY8zA0bC2dE4fG6hI8jK',
  name: 'ChatGPT',
  host: 'chatgpt.com',
  connectedAt: '2026-11-20T12:00:00.000Z',
};

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('The motion of "Apps conectadas"', () => {
  let httpTesting: HttpTestingController;
  let fixture: ComponentFixture<ConnectedAppsPage>;
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [ConnectedAppsPage],
      providers: [
        provideI18n(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
      // What leaves is held on the page by Angular's leave animations, off in tests by default.
      animationsEnabled: true,
    });
    httpTesting = TestBed.inject(HttpTestingController);
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
    await TestBed.inject(Motion).load();
  });

  afterEach(() => {
    // `Session` asks for the session once created, and the page creates it.
    for (const request of httpTesting.match('/api/auth/session')) request.flush(null);
    httpTesting.verify();
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  async function listed(applications: ConnectedApplication[]): Promise<void> {
    fixture = TestBed.createComponent(ConnectedAppsPage);
    TestBed.tick();
    httpTesting.expectOne('/api/me/connected-apps').flush(applications);
    await pass();
  }

  function page(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function row(name: string): HTMLElement {
    const found = [...page().querySelectorAll<HTMLElement>('.list li')].find(
      (each) => each.querySelector('.title')?.textContent.trim() === name,
    );
    if (!found) throw new Error(`No row for ${name}`);
    return found;
  }

  function button(within: HTMLElement, name: string): HTMLButtonElement {
    const found = [...within.querySelectorAll<HTMLButtonElement>('button')].find(
      (each) => each.textContent.trim() === name,
    );
    if (!found) throw new Error(`No button ${name}`);
    return found;
  }

  async function pass(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  async function disconnect(application: ConnectedApplication): Promise<void> {
    button(row(application.name), 'Desconectar').click();
    await pass();
    clock.advance(400);
    const yes = button(row(application.name), 'Sí');
    yes.focus();
    yes.click();
    await pass();
    httpTesting.expectOne(`/api/me/connected-apps/${application.id}`).flush({ disconnected: true });
    await pass();
  }

  it('folds a disconnected row away, the focus on the heading', async () => {
    await listed([claude, chatgpt]);
    const going = row('Claude');

    await disconnect(claude);

    expect(going.isConnected).toBe(true);
    expect(going.inert).toBe(true);
    expect(document.activeElement).toBe(page().querySelector('h1'));
    clock.advance(400);
    await vi.waitFor(() => {
      expect(going.isConnected).toBe(false);
    });
  });

  it('moves the focus to the heading when the answer comes with the focus nowhere', async () => {
    await listed([claude, chatgpt]);
    button(row('Claude'), 'Desconectar').click();
    await pass();
    clock.advance(400);
    button(row('Claude'), 'Sí').click();
    await pass();
    (document.activeElement as HTMLElement | null)?.blur();

    httpTesting.expectOne(`/api/me/connected-apps/${claude.id}`).flush({ disconnected: true });
    await pass();

    expect(document.activeElement).toBe(page().querySelector('h1'));
  });

  it('moves the focus to the heading from a row whose answer comes with another before a render', async () => {
    await listed([claude, chatgpt]);
    for (const application of [claude, chatgpt]) {
      button(row(application.name), 'Desconectar').click();
      await pass();
      clock.advance(400);
      button(row(application.name), 'Sí').click();
      await pass();
    }
    const requests = [claude, chatgpt].map((application) =>
      httpTesting.expectOne(`/api/me/connected-apps/${application.id}`),
    );
    row('ChatGPT').querySelector('button')?.focus();
    expect(row('ChatGPT').contains(document.activeElement)).toBe(true);

    for (const request of requests) request.flush({ disconnected: true });
    await pass();

    expect(document.activeElement).toBe(page().querySelector('h1'));
  });

  it('fades what is said of no application in over the list in a brief crossfade as the last one is disconnected', async () => {
    await listed([claude]);
    const list = page().querySelector('.list')?.parentElement ?? null;

    await disconnect(claude);

    expect(list?.isConnected).toBe(true);
    expect(list?.inert).toBe(true);
    expect(list?.getAttribute('aria-hidden')).toBe('true');
    expect(page().querySelector('.empty')).not.toBeNull();
    expect(document.activeElement).toBe(page().querySelector('h1'));
    clock.advance(100);
    await vi.waitFor(() => {
      expect(list?.isConnected).toBe(false);
    });
  });
});
