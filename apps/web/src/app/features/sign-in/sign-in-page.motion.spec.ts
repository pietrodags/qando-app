import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Session } from '../../core/auth/session';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { SignInPage } from './sign-in-page';

const sendCode = { method: 'POST', url: '/api/auth/sign-in-code' };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('The motion of the sign-in page', () => {
  let fixture: ComponentFixture<SignInPage>;
  let httpTesting: HttpTestingController;
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [SignInPage],
      providers: [
        provideI18n(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
      // A part that leaves is held on the page by Angular's leave animations, off in tests by
      // default.
      animationsEnabled: true,
    });
    httpTesting = TestBed.inject(HttpTestingController);
    installTestScreen();
    clock = installMotionClock();
    resizes = installResizeObserver();
    await TestBed.inject(Motion).load();
    TestBed.inject(Motion).curve.set('smooth');
    // The app asked for the session when it started: there was none.
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(null);
    fixture = TestBed.createComponent(SignInPage);
    await pass();
  });

  afterEach(() => {
    httpTesting.verify();
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
  });

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function find(selector: string): HTMLElement | null {
    return element().querySelector<HTMLElement>(selector);
  }

  function button(name: string): HTMLButtonElement {
    const found = Array.from(element().querySelectorAll('button')).find(
      (candidate) => candidate.textContent.trim() === name,
    );
    if (!found) throw new Error(`No button ${name}`);
    return found;
  }

  async function pass(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  async function advance(ms: number): Promise<void> {
    clock.advance(ms);
    await pass();
  }

  async function typeEmail(value: string): Promise<void> {
    const field = find('#sign-in-email') as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await pass();
  }

  async function submit(): Promise<void> {
    find('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await pass();
  }

  function expectGoing(part: HTMLElement | null): void {
    expect(part?.isConnected).toBe(true);
    expect(part?.inert).toBe(true);
    expect(part?.getAttribute('aria-hidden')).toBe('true');
  }

  it('fades the code step in over the email in a brief crossfade, and the email back as it is changed', async () => {
    const email = find('.step');
    await typeEmail('ana@example.com');

    await submit();
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
    await pass();

    expectGoing(email);
    expect(find('app-sign-in-code')).not.toBeNull();
    await advance(100);
    expect(email?.isConnected).toBe(false);

    button('Cambiar email').click();
    await pass();

    expectGoing(find('app-sign-in-code'));
    expect(document.activeElement).toBe(find('#sign-in-email'));
    await advance(100);
    expect(find('app-sign-in-code')).toBeNull();
  });

  it('unfolds what is said of an email that is not one, and folds it as the email is typed again', async () => {
    await typeEmail('ana@');

    await submit();

    expect(find('#sign-in-email-error')?.style.height).toBe('0px');
    await advance(400);
    expect(find('#sign-in-email-error')?.getAttribute('style') ?? '').toBe('');

    await typeEmail('ana@e');

    expect(find('#sign-in-email-error')?.textContent).toContain(
      'Revisa el email: no parece una dirección completa.',
    );
    await advance(400);
    await vi.waitFor(() => {
      expect(find('#sign-in-email-error')).toBeNull();
    });
  });
});
