import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { Session } from '../auth/session';
import { provideI18n } from '../i18n/provide-i18n';
import { AccountDeletion } from './account-deletion';

const sendCode = { method: 'POST', url: '/api/me/deletion-code' };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('The motion of the account deletion', () => {
  let fixture: ComponentFixture<AccountDeletion>;
  let httpTesting: HttpTestingController;
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(async () => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    TestBed.configureTestingModule({
      imports: [AccountDeletion],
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
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush({ name: 'Ana', email: 'ana@example.com' });
    fixture = TestBed.createComponent(AccountDeletion);
    fixture.componentRef.setInput('email', 'ana@example.com');
    await pass();
  });

  afterEach(() => {
    httpTesting.verify();
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  });

  function find(selector: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector);
  }

  function send(): HTMLButtonElement {
    const found = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((candidate) => candidate.textContent.trim() === 'Enviar código');
    if (!found) throw new Error('No "Enviar código"');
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

  it('fades the code in over the question in a brief crossfade', async () => {
    const question = find('.question')?.parentElement ?? null;

    send().click();
    await pass();
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
    await pass();

    expect(question?.isConnected).toBe(true);
    expect(question?.inert).toBe(true);
    expect(question?.getAttribute('aria-hidden')).toBe('true');
    expect(find('app-code-step')).not.toBeNull();
    await advance(150);
    expect(question?.isConnected).toBe(false);
  });

  it('unfolds what is said of a code not sent with the room over it, and folds both as it is sent again', async () => {
    send().click();
    await pass();
    httpTesting.expectOne(sendCode).flush(null, { status: 500, statusText: 'Server Error' });
    await pass();

    expect(find('app-failure-notice')?.style.height).toBe('0px');
    await advance(400);
    expect(find('app-failure-notice')?.getAttribute('style') ?? '').toBe('');

    send().click();
    await pass();

    expect(find('app-failure-notice')?.textContent).toContain('No se ha podido enviar el código.');
    await advance(400);
    await vi.waitFor(() => {
      expect(find('app-failure-notice')).toBeNull();
    });
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
    await pass();
  });
});
