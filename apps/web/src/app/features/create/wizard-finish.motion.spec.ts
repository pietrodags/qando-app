import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Session } from '../../core/auth/session';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { installHeights } from '../../../test/heights';
import { installTestScreen } from '../../../test/media-queries';
import { type MotionClock, installMotionClock } from '../../../test/motion-clock';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import { Motion } from '../../shared/ui/motion';
import { type DateSelection, NO_DATES } from './date-selection';
import { NO_ENDING, newDraft } from './wizard-draft';
import { WizardFinish } from './wizard-finish';

const ana = { name: 'Ana', email: 'ana@example.com' };
const draft = { ...newDraft(), id: 'dR4fT0fC3n4D3v3r4n0_-1' };
const twoSaturdays: DateSelection = { ...NO_DATES, singles: ['2026-11-28', '2026-12-05'] };
const FAILED = { error: { code: 'INTERNAL', message: 'x', details: [] } };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('The motion of the last step', () => {
  let fixture: ComponentFixture<WizardFinish>;
  let httpTesting: HttpTestingController;
  let clock: MotionClock;
  let resizes: TestResizeObserver;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 20, 12));
    TestBed.configureTestingModule({
      imports: [WizardFinish],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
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
  });

  afterEach(() => {
    httpTesting.verify();
    clock.uninstall();
    resizes.uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  async function render({
    account = ana,
    organizerName = 'Ana',
  }: { account?: typeof ana | null; organizerName?: string } = {}): Promise<void> {
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(account);
    await settle();
    fixture = TestBed.createComponent(WizardFinish);
    fixture.componentRef.setInput('details', {
      organizerName,
      nameFor: ana.email,
      title: 'Cena de verano',
    });
    fixture.componentRef.setInput('draft', draft);
    fixture.componentRef.setInput('selection', twoSaturdays);
    fixture.componentRef.setInput('step', 3);
    fixture.componentRef.setInput('ending', NO_ENDING);
    fixture.componentRef.setInput('code', null);
    await fixture.whenStable();
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function find(selector: string): HTMLElement | null {
    return element().querySelector<HTMLElement>(selector);
  }

  function get(selector: string): HTMLElement {
    const found = find(selector);
    if (found === null) throw new Error(`No ${selector} on the page`);
    return found;
  }

  function button(name: string): HTMLButtonElement {
    const found = Array.from(element().querySelectorAll('button')).find(
      (candidate) =>
        (candidate.getAttribute('aria-label') ?? candidate.textContent.trim()) === name,
    );
    if (!found) throw new Error(`No button ${name}`);
    return found;
  }

  async function pass(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  async function click(target: HTMLElement): Promise<void> {
    target.click();
    await pass();
  }

  async function type(field: HTMLInputElement, value: string): Promise<void> {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await pass();
  }

  async function pickDay(day: number): Promise<void> {
    const select = get('app-deadline-field select[aria-label="Día"]') as HTMLSelectElement;
    select.value = String(day);
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  function expectGoing(part: HTMLElement | null): void {
    expect(part?.isConnected).toBe(true);
    expect(part?.inert).toBe(true);
    expect(part?.getAttribute('aria-hidden')).toBe('true');
  }

  async function advance(ms: number): Promise<void> {
    clock.advance(ms);
    await pass();
  }

  describe('the warning of a deadline after the first date', () => {
    it('unfolds as the deadline passes the first date', async () => {
      await render();

      await pickDay(28);

      expect(get('.warning').style.height).toBe('0px');
      clock.advance(400);
      expect(get('.warning').getAttribute('style') ?? '').toBe('');
    });

    it('folds as the deadline comes back before it, telling the date until it has gone', async () => {
      await render();
      await pickDay(28);
      clock.advance(400);

      await pickDay(25);

      expect(get('.warning').textContent).toContain('el sábado 28 de noviembre');
      clock.advance(400);
      await vi.waitFor(() => {
        expect(find('.warning')).toBeNull();
      });
    });
  });

  describe('what is said of the name refused', () => {
    it('comes at once as "Crear" stops, and goes at once as the name is typed again', async () => {
      await render({ account: { ...ana, name: '' }, organizerName: '' });

      await click(button('Crear'));

      expect(get('#organizer-name-error').getAttribute('style')).toBeNull();
      await type(get('app-organizer-name-field input') as HTMLInputElement, 'A');
      expect(find('#organizer-name-error')).toBeNull();
    });
  });

  describe('the email refused', () => {
    it('is said at once in place of the hint, and the hint is back at once as it is typed', async () => {
      await render({ account: null });
      const field = get('#event-email') as HTMLInputElement;
      await type(field, 'ana@');
      const hint = get('#event-email-hint');

      await click(button('Crear'));

      expect(get('#event-email-error').getAttribute('style')).toBeNull();
      expect(getComputedStyle(hint).visibility).toBe('hidden');
      expect(hint.closest('[inert]')).toBeNull();

      await type(field, 'ana@example.co');

      expect(find('#event-email-error')).toBeNull();
      expect(getComputedStyle(hint).visibility).toBe('visible');
    });
  });

  describe('signing out', () => {
    it('fades the email field in over the account, the focus in it, the box of both gliding from the account’s height, not the step', async () => {
      installHeights();
      await render({ account: { ...ana, name: '' } });
      const account = get('.email').parentElement;
      account?.setAttribute('data-height', '60');
      resizes.draw();

      await click(button('Cerrar sesión'));
      httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
      await pass();

      expectGoing(account);
      expect(get('.who').style.height).toBe('60px');
      expect(element().style.height).toBe('');
      expect(document.activeElement).toBe(find('#event-email'));
      await advance(150);
      expect(account?.isConnected).toBe(true);
      await advance(250);
      expect(account?.isConnected).toBe(false);
      expect(get('.who').style.height).toBe('');
    });
  });

  describe('the code', () => {
    it('fades in over the fields in a brief crossfade, the fields out of reach, and the fields back as the email is changed', async () => {
      await render({ account: null });
      await type(get('#event-email') as HTMLInputElement, 'ana@example.com');

      await click(button('Crear'));
      httpTesting.expectOne('/api/auth/sign-in-code').flush({ sent: true, resendAfterSeconds: 30 });
      await pass();

      const fields = get('form.finish');
      expect(find('app-sign-in-code')).not.toBeNull();
      expectGoing(fields);
      await advance(100);
      expect(fields.isConnected).toBe(false);

      await click(button('Cambiar email'));

      expectGoing(get('.code-step'));
      expect(document.activeElement).toBe(find('#event-email'));
      await advance(100);
      expect(find('.code-step')).toBeNull();
    });
  });

  describe('a failed create', () => {
    it('unfolds its notice under the arrows, and folds it as "Reintentar" sends again', async () => {
      await render();
      await click(button('Crear'));
      httpTesting
        .expectOne('/api/events')
        .flush(FAILED, { status: 500, statusText: 'Internal Server Error' });
      await pass();

      expect(get('.failure').style.height).toBe('0px');
      clock.advance(400);

      await click(button('Reintentar'));

      expect(get('.failure').textContent).toContain('No se ha podido crear el evento.');
      clock.advance(400);
      await vi.waitFor(() => {
        expect(find('.failure')).toBeNull();
      });
      httpTesting.expectOne('/api/events');
    });

    it('unfolds what it says of a code that could not be sent', async () => {
      await render({ account: null });
      await type(get('#event-email') as HTMLInputElement, 'ana@example.com');

      await click(button('Crear'));
      httpTesting
        .expectOne('/api/auth/sign-in-code')
        .flush(FAILED, { status: 500, statusText: 'Internal Server Error' });
      await pass();

      expect(get('app-failure-notice.failure').style.height).toBe('0px');
    });
  });
});
