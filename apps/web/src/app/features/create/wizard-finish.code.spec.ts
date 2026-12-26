import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signedInMark } from '@qando/contracts';
import { ManagementTokens } from '../../core/auth/management-tokens';
import { Session } from '../../core/auth/session';
import { WholeNavigation } from '../../core/auth/whole-navigation';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { Toaster } from '../../shared/ui/toast';
import { type DateSelection, NO_DATES } from './date-selection';
import { type CodeWait, type EventEnding, NO_ENDING, newDraft } from './wizard-draft';
import { type CreatedEvent, WizardFinish } from './wizard-finish';

const ana = { name: 'Ana', email: 'ana@example.com' };
const nameless = { ...ana, name: '' };
const session = { method: 'GET', url: '/api/auth/session' };
const sendCode = { method: 'POST', url: '/api/auth/sign-in-code' };
const signIn = { method: 'POST', url: '/api/auth/sign-in' };
const signOut = { method: 'POST', url: '/api/auth/sign-out' };
const changeName = { method: 'PATCH', url: '/api/me' };
const createRequest = { method: 'POST', url: '/api/events' };
const created = {
  participationId: 'uHuaiU4BzZfa7oUR2OC3QQ',
  resultsId: 'r3sUlTs4BzZfa7oUR2OC3QQ',
};
const draft = { ...newDraft(), id: 'dR4fT0fC3n4D3v3r4n0_-1' };
const twoSaturdays: DateSelection = { ...NO_DATES, singles: ['2026-11-28', '2026-12-05'] };
const now = new Date(2026, 10, 20, 12).getTime();

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

function signedOutAnswer(request: TestRequest): void {
  request.flush(
    { error: { code: 'UNAUTHENTICATED', message: 'x', details: [] } },
    { status: 401, statusText: 'Unauthorized' },
  );
}

describe('WizardFinish, "Crear" with a code', () => {
  let fixture: ComponentFixture<WizardFinish>;
  let httpTesting: HttpTestingController;
  let sending: boolean[];
  let createdEvents: CreatedEvent[];
  let opened: string[];

  beforeEach(() => {
    opened = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    TestBed.configureTestingModule({
      imports: [WizardFinish],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: WholeNavigation, useValue: { open: (to: string) => opened.push(to) } },
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    document.body.replaceChildren();
  });

  async function render({
    account = null,
    ending = NO_ENDING,
    code = null,
    name = '',
    nameFor = 'ana@example.com',
  }: {
    account?: typeof ana | null | 'unanswered';
    ending?: EventEnding;
    code?: CodeWait | null;
    name?: string;
    nameFor?: string;
  } = {}): Promise<void> {
    TestBed.inject(Session);
    const asked = httpTesting.expectOne(session);
    if (account === 'unanswered') asked.error(new ProgressEvent('error'));
    else asked.flush(account);
    await settle();
    fixture = TestBed.createComponent(WizardFinish);
    fixture.componentRef.setInput('details', {
      organizerName: name,
      nameFor,
      title: 'Cena de verano',
    });
    fixture.componentRef.setInput('draft', draft);
    fixture.componentRef.setInput('selection', twoSaturdays);
    fixture.componentRef.setInput('step', 3);
    fixture.componentRef.setInput('ending', ending);
    fixture.componentRef.setInput('code', code);
    sending = [];
    createdEvents = [];
    fixture.componentInstance.sending.subscribe((on) => sending.push(on));
    fixture.componentInstance.created.subscribe((event) => createdEvents.push(event));
    await fixture.whenStable();
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(selector: string): string {
    return element().querySelector(selector)?.textContent.trim().replace(/\s+/g, ' ') ?? 'none';
  }

  function buttonNamed(name: string): HTMLButtonElement | undefined {
    return Array.from(element().querySelectorAll('button')).find(
      (candidate) =>
        (candidate.getAttribute('aria-label') ??
          (candidate.querySelector('span:not(.unseen)') ?? candidate).textContent.trim()) === name,
    );
  }

  function button(name: string): HTMLButtonElement {
    const found = buttonNamed(name);
    if (!found) throw new Error(`No button ${name}`);
    return found;
  }

  function emailField(): HTMLInputElement | null {
    return element().querySelector<HTMLInputElement>('input[type="email"]');
  }

  function codeField(): HTMLInputElement {
    const found = element().querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]');
    if (!found) throw new Error('No code field');
    return found;
  }

  function alerts(): string[] {
    return Array.from(element().querySelectorAll('[role="alert"]'), (alert) =>
      alert.textContent.trim().replace(/\s+/g, ' '),
    );
  }

  async function pass(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  async function click(target: HTMLElement): Promise<void> {
    target.click();
    await pass();
  }

  async function typeEmail(value: string): Promise<void> {
    const field = emailField();
    if (!field) throw new Error('No email field');
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await pass();
  }

  async function typeCode(value: string): Promise<void> {
    codeField().value = value;
    codeField().dispatchEvent(new Event('input'));
    await pass();
  }

  function code(): CodeWait | null {
    return fixture.componentInstance.code();
  }

  function ending(): EventEnding {
    return fixture.componentInstance.ending();
  }

  function nameField(): HTMLInputElement | null {
    return element().querySelector<HTMLInputElement>('#organizer-name');
  }

  async function typeName(value: string): Promise<void> {
    const field = nameField();
    if (!field) throw new Error('No name field');
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await pass();
  }

  async function rightCodeOf(account: typeof ana): Promise<void> {
    await typeCode('482915');
    httpTesting.expectOne(signIn).flush({ signedIn: true });
    await pass();
    httpTesting.expectOne(session).flush(account);
    await pass();
  }

  async function codeSentTo(email: string): Promise<void> {
    await typeEmail(email);
    await click(button('Crear'));
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
    await pass();
  }

  describe('without a session', () => {
    it('asks for the email under its label, the code it will be sent told under it', async () => {
      await render();

      const field = emailField();
      expect(field?.labels?.[0]?.textContent.trim()).toBe(
        'Tu email, para recibir un resumen y los resultados.',
      );
      expect(field?.placeholder).toBe('tu@email.com');
      expect(field?.getAttribute('autocomplete')).toBe('email');
      const hint = element().querySelector('#event-email-hint');
      expect(hint?.textContent.trim()).toBe('Te enviaremos un código para confirmar tu email.');
      expect(field?.getAttribute('aria-describedby')).toBe('event-email-hint');
      expect(element().querySelector('.email')).toBeNull();
    });

    it('ends that line with "Privacidad y condiciones", left out of what describes the field', async () => {
      await render();

      const line = element().querySelector('#event-email-hint')?.parentElement;
      expect(line?.lastElementChild?.querySelector('a')?.textContent.trim()).toBe(
        'Privacidad y condiciones',
      );
      expect(element().querySelector('#event-email-hint app-privacy-link')).toBeNull();
    });

    describe('with Google', () => {
      const startGoogle = { method: 'POST', url: '/api/auth/google' };

      it('is offered between the label and the field, and comes back to the wizard', async () => {
        await render();

        const label = element().querySelector('label[for="event-email"]');
        const offer = label?.nextElementSibling;
        expect(offer?.tagName).toBe('APP-CONTINUE-WITH-GOOGLE');
        expect(offer?.nextElementSibling).toBe(emailField());
        expect(offer?.querySelector('.or')?.textContent.trim()).toBe('o escríbelo aquí');

        await click(button('Continuar con Google'));
        const asked = httpTesting.expectOne(startGoogle);
        expect(asked.request.body).toMatchObject({ returnTo: '/new' });
        expect(asked.request.body).not.toHaveProperty('email');
        asked.flush({ continueTo: 'https://accounts.google.com/x' });
        await pass();

        expect(opened).toEqual(['https://accounts.google.com/x']);
        expect(sending).toEqual([]);
      });

      it('is off while a code is on its way', async () => {
        await render();
        await typeEmail('ana@example.com');

        await click(button('Crear'));

        expect(button('Continuar con Google').matches(':disabled')).toBe(true);
        httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
        await pass();
      });

      it('is not offered in a browser Google refuses', async () => {
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('x; wv) Safari/537.36');
        await render();

        expect(buttonNamed('Continuar con Google')).toBeUndefined();
        expect(element().textContent).not.toContain('o escríbelo aquí');
        expect(emailField()).not.toBeNull();
      });
    });

    it('keeps the email as it is typed, with what else the step asks', async () => {
      await render();

      await typeEmail('Ana@Example.com');

      expect(ending().email).toBe('Ana@Example.com');
    });

    it('opens with the email the page held', async () => {
      await render({ ending: { ...NO_ENDING, email: 'ana@exmaple.com' } });

      expect(emailField()?.value).toBe('ana@exmaple.com');
    });

    it.each([
      ['empty', ''],
      ['not an address', 'ana@'],
    ])(
      'sends nothing for an email %s and says so, the focus in the field, until it changes',
      async (_, typed) => {
        await render();
        await typeEmail(typed);

        await click(button('Crear'));

        httpTesting.expectNone(sendCode);
        expect(alerts()).toEqual(['Revisa el email: no parece una dirección completa.']);
        const hint = element().querySelector('#event-email-hint');
        expect(hint && getComputedStyle(hint).visibility).toBe('hidden');
        expect(emailField()?.getAttribute('aria-invalid')).toBe('true');
        expect(emailField()?.getAttribute('aria-describedby')).toBe('event-email-error');
        expect(document.activeElement).toBe(emailField());
        expect(sending).toEqual([]);

        await typeEmail('ana@example.com');

        expect(alerts()).toEqual([]);
        expect(emailField()?.hasAttribute('aria-invalid')).toBe(false);
      },
    );

    it('sends a code to the email, trimmed and in lower case, and asks for it in the step', async () => {
      await render();
      await typeEmail(' Ana@Example.com ');

      await click(button('Crear'));
      const request = httpTesting.expectOne(sendCode);
      expect(request.request.body).toEqual({ email: 'ana@example.com' });
      expect(sending).toEqual([true]);
      request.flush({ sent: true, resendAfterSeconds: 30 });
      await pass();

      expect(sending).toEqual([true, false]);
      expect(code()).toEqual({
        email: 'ana@example.com',
        resendAt: now + 30_000,
        sessionExpired: false,
      });
      expect(text('h2')).toBe('Escribe el código');
      expect(text('.lead strong')).toBe('ana@example.com');
      expect(text('.hint')).toBe('');
      expect(element().querySelector('.expired')).toBeNull();
      expect(buttonNamed('Crear')).toBeUndefined();
      expect(element().querySelector('.nav')).toBeNull();
      expect(document.activeElement).toBe(codeField());
      httpTesting.expectNone(createRequest);
    });

    it.each([
      [
        'could not be delivered',
        { error: { code: 'CODE_NOT_DELIVERED', message: 'x', details: [] } },
        { status: 502, statusText: 'Bad Gateway' },
        'No hemos podido enviarte el código. Inténtalo de nuevo.',
      ],
      [
        'was refused: too many codes',
        { error: { code: 'RATE_LIMITED', message: 'x', details: [] } },
        { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '720' } },
        'Has pedido demasiados códigos. Podrás pedir otro en 12 min.',
      ],
    ])('keeps the step and says so when the code %s', async (_, body, answer, said) => {
      await render();
      await typeEmail('ana@example.com');

      await click(button('Crear'));
      httpTesting.expectOne(sendCode).flush(body, answer);
      await pass();

      expect(code()).toBeNull();
      expect(emailField()?.value).toBe('ana@example.com');
      expect(alerts()).toEqual([said]);
      expect(element().querySelector('.nav + .failure')).not.toBeNull();
      expect(sending).toEqual([true, false]);
    });

    it('sends a code again with "Crear" once it could not be delivered', async () => {
      await render();
      await typeEmail('ana@example.com');
      await click(button('Crear'));
      httpTesting
        .expectOne(sendCode)
        .flush(
          { error: { code: 'CODE_NOT_DELIVERED', message: 'x', details: [] } },
          { status: 502, statusText: 'Bad Gateway' },
        );
      await pass();

      await click(button('Crear'));
      httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
      await pass();

      expect(code()?.email).toBe('ana@example.com');
    });

    it('sends nothing again to the same email while its limit of codes lasts', async () => {
      await render();
      await typeEmail('ana@example.com');
      await click(button('Crear'));
      httpTesting
        .expectOne(sendCode)
        .flush(
          { error: { code: 'RATE_LIMITED', message: 'x', details: [] } },
          { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '25' } },
        );
      await pass();

      await click(button('Crear'));

      httpTesting.expectNone(sendCode);
      expect(alerts()).toEqual(['Has pedido demasiados códigos. Podrás pedir otro en 25 s.']);
    });

    it('sends a code to another email at once after a limit of codes for the last one', async () => {
      await render();
      await typeEmail('ana@exmaple.com');
      await click(button('Crear'));
      httpTesting
        .expectOne(sendCode)
        .flush(
          { error: { code: 'RATE_LIMITED', message: 'x', details: [] } },
          { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '25' } },
        );
      await pass();

      await typeEmail('ana@example.com');
      expect(alerts()).toEqual([]);
      await click(button('Crear'));

      const request = httpTesting.expectOne(sendCode);
      expect(request.request.body).toEqual({ email: 'ana@example.com' });
      request.flush({ sent: true, resendAfterSeconds: 30 });
      await pass();
      expect(code()?.email).toBe('ana@example.com');
    });

    it('signs in with the right code, then creates the event of an account that has a name', async () => {
      await render();
      await codeSentTo('ana@example.com');

      await typeCode('482915');
      const check = httpTesting.expectOne(signIn);
      expect(check.request.body).toEqual({ email: 'ana@example.com', code: '482915' });
      check.flush({ signedIn: true });
      await pass();
      httpTesting.expectOne(session).flush(ana);
      await pass();

      expect(code()).toBeNull();
      expect(text('.email')).toBe('ana@example.com');
      expect(document.activeElement).toBe(button('Crear'));
      expect(element().querySelector('.spinner')).not.toBeNull();
      const request = httpTesting.expectOne(createRequest);
      expect(request.request.body).toMatchObject({ title: 'Cena de verano' });
      expect(request.request.body).not.toHaveProperty('organizerName');
      request.flush(created);
      await pass();

      expect(createdEvents).toEqual([
        {
          participationId: created.participationId,
          deadline: '2026-11-27',
          title: 'Cena de verano',
          votingOpen: true,
        },
      ]);
    });

    describe('the right code of an account without a name', () => {
      const failed = 'No se ha podido crear el evento. Inténtalo de nuevo.';

      async function askedName(): Promise<void> {
        await render();
        await codeSentTo('ana@example.com');
        await rightCodeOf(nameless);
      }

      async function giveName(name: string): Promise<TestRequest> {
        await typeName(name);
        await click(button('Crear evento'));
        return httpTesting.expectOne(changeName);
      }

      it('asks for it under the code, the cursor in it, in place of the lines about another code', async () => {
        await askedName();

        expect(text('h2')).toBe('Escribe el código');
        expect(text('[role="status"]')).toBe('Código correcto. Solo falta tu nombre.');
        expect(nameField()?.value).toBe('');
        expect(document.activeElement).toBe(nameField());
        expect(alerts()).toEqual([]);
        expect(buttonNamed('Cambiar email')).toBeUndefined();
        expect(button('Crear evento').form).toBe(nameField()?.form);
        httpTesting.expectNone(createRequest);
      });

      it('is waited for no more: the page kept over a reload is the last step’s', async () => {
        await askedName();

        expect(code()).toBeNull();
        expect(sending).toEqual([true, false]);
      });

      it('gives it the name, then creates the event, the step still until it is created', async () => {
        await askedName();

        const naming = await giveName(' Ana ');
        expect(naming.request.body).toEqual({ name: 'Ana', ifStill: nameless });
        expect(sending).toEqual([true, false, true]);
        expect(nameField()?.matches(':disabled')).toBe(true);
        expect(button('Creando…').getAttribute('aria-disabled')).toBe('true');
        expect(document.activeElement).toBe(button('Creando…'));
        naming.flush(ana);
        await pass();
        expect(text('h2')).toBe('Escribe el código');
        httpTesting.expectOne(createRequest).flush(created);
        await pass();

        expect(createdEvents).toHaveLength(1);
        expect(text('h2')).toBe('Escribe el código');
      });

      it('stops "Crear evento" without the name, saying so under it, the cursor in it', async () => {
        await askedName();
        button('Crear evento').focus();

        await click(button('Crear evento'));

        expect(alerts()).toEqual(['Escribe tu nombre.']);
        expect(document.activeElement).toBe(nameField());
        expect(sending).toEqual([true, false]);
      });

      it('stays, saying so, when the name could not be saved, and "Crear evento" tries again', async () => {
        await askedName();
        const naming = await giveName('Ana');
        naming.error(new ProgressEvent('error'));
        await pass();
        httpTesting.expectOne(session).flush(nameless);
        await pass();

        expect(alerts()).toEqual([failed]);
        expect(text('h2')).toBe('Escribe el código');
        expect(nameField()?.value).toBe('Ana');
        expect(buttonNamed('Reintentar')).toBeUndefined();

        const again = await giveName('Ana');
        expect(alerts()).toEqual([]);
        again.flush(ana);
        await pass();
        httpTesting.expectOne(createRequest).flush(created);
        await pass();
        expect(createdEvents).toHaveLength(1);
      });

      it('leaves the step to the fields once it is named but its event failed, the focus on "Crear"', async () => {
        await askedName();
        const naming = await giveName('Ana');
        naming.flush(ana);
        await pass();
        httpTesting.expectOne(createRequest).error(new ProgressEvent('error'));
        await pass();

        expect(element().querySelector('h2')).toBeNull();
        expect(text('.who-name')).toBe('Ana');
        expect(alerts()).toEqual([failed]);
        expect(buttonNamed('Reintentar')).toBeDefined();
        expect(document.activeElement).toBe(button('Crear'));
      });

      describe('when another account without a name is signed in meanwhile', () => {
        const bea = { ...nameless, email: 'bea@example.com' };

        function expectAskedOfBea(): void {
          expect(element().querySelector('h2')).toBeNull();
          expect(element().textContent).toContain('bea@example.com');
          expect(nameField()?.value).toBe('');
          expect(document.activeElement).toBe(nameField());
          expect(alerts()).toEqual(['Escribe tu nombre.']);
          httpTesting.expectNone(changeName);
          httpTesting.expectNone(createRequest);
        }

        it('asks it for its own, found as the name typed was not given to it', async () => {
          await askedName();
          const naming = await giveName('Ana');

          naming.flush(bea);
          await pass();
          httpTesting.expectOne(session).flush(bea);
          await pass();

          expectAskedOfBea();
          expect(sending).toEqual([true, false, true, false]);
        });

        it('asks it for its own, found by a question already on its way', async () => {
          await askedName();
          await typeName('Ana');
          void TestBed.inject(Session).refresh();
          await click(button('Crear evento'));

          httpTesting.expectOne(session).flush(bea);
          await pass();

          expectAskedOfBea();
        });
      });

      it('leaves the step to the fields once it is named in the account menu', async () => {
        await askedName();

        void TestBed.inject(Session).changeName('Ana');
        httpTesting.expectOne(changeName).flush(ana);
        await pass();

        expect(element().querySelector('h2')).toBeNull();
        expect(text('.who-name')).toBe('Ana');
        httpTesting.expectNone(createRequest);
      });

      it('leaves the step to the fields, for good, once it is signed out', async () => {
        await askedName();
        await click(button('Crear evento'));

        void TestBed.inject(Session).signOut();
        httpTesting.expectOne(signOut).flush({ signedOut: true });
        await pass();
        expect(element().querySelector('h2')).toBeNull();
        expect(emailField()?.value).toBe('ana@example.com');

        void TestBed.inject(Session).refresh();
        httpTesting.expectOne(session).flush(nameless);
        await pass();
        expect(element().querySelector('h2')).toBeNull();
        expect(nameField()?.value).toBe('');
        expect(alerts()).toEqual([]);
      });
    });

    it('creates the event once the session is read again, when reading it after the code failed', async () => {
      await render();
      await codeSentTo('ana@example.com');
      await typeCode('482915');
      httpTesting.expectOne(signIn).flush({ signedIn: true });
      await pass();

      httpTesting.expectOne(session).error(new ProgressEvent('error'));
      await pass();
      httpTesting.expectOne(session).flush(ana);
      await pass();

      httpTesting.expectNone(sendCode);
      httpTesting.expectOne(createRequest).flush(created);
      await pass();
      expect(createdEvents).toHaveLength(1);
    });

    it('comes back to the step with "Cambiar email", the email as typed and the focus in it', async () => {
      await render();
      await codeSentTo('ana@exmaple.com');

      await click(button('Cambiar email'));

      expect(code()).toBeNull();
      expect(emailField()?.value).toBe('ana@exmaple.com');
      expect(document.activeElement).toBe(emailField());
      expect(buttonNamed('Crear')).toBeDefined();
    });

    it('opens on the code the page held, with the seconds left to ask for another', async () => {
      await render({
        code: { email: 'ana@example.com', resendAt: now + 12_400, sessionExpired: false },
      });

      expect(text('h2')).toBe('Escribe el código');
      expect(text('.lead strong')).toBe('ana@example.com');
      expect(buttonNamed('Reenviar código en 13 s')).toBeDefined();
      expect(emailField()).toBeNull();
    });

    it('opens a code that may be asked again at once with the button on', async () => {
      await render({
        code: { email: 'ana@example.com', resendAt: now - 5_000, sessionExpired: false },
      });

      expect(buttonNamed('Reenviar código')?.disabled).toBe(false);
    });

    it('drops the code waited for once signed in another way', async () => {
      await render({
        code: { email: 'ana@example.com', resendAt: now, sessionExpired: false },
      });

      void TestBed.inject(Session).refresh();
      httpTesting.expectOne(session).flush(ana);
      await pass();

      expect(code()).toBeNull();
      expect(text('.email')).toBe('ana@example.com');
    });

    it('says no more of a code that could not be sent once signed in another way', async () => {
      await render();
      await typeEmail('ana@example.com');
      await click(button('Crear'));
      httpTesting
        .expectOne(sendCode)
        .flush(
          { error: { code: 'CODE_NOT_DELIVERED', message: 'x', details: [] } },
          { status: 502, statusText: 'Bad Gateway' },
        );
      await pass();

      void TestBed.inject(Session).refresh();
      httpTesting.expectOne(session).flush(ana);
      await pass();
      expect(alerts()).toEqual([]);
      expect(element().querySelector('app-failure-notice')).toBeNull();

      await click(button('Crear'));
      httpTesting
        .expectOne(createRequest)
        .flush(
          { error: { code: 'INTERNAL', message: 'x', details: [] } },
          { status: 500, statusText: 'Internal Server Error' },
        );
      await pass();

      expect(alerts()).toEqual(['No se ha podido crear el evento. Inténtalo de nuevo.']);
    });

    it.each([
      ['sent', { sent: true, resendAfterSeconds: 30 }, { status: 200, statusText: 'OK' }],
      [
        'not sent',
        { error: { code: 'CODE_NOT_DELIVERED', message: 'x', details: [] } },
        { status: 502, statusText: 'Bad Gateway' },
      ],
    ])(
      'says nothing of a code %s once signed in another way while it was asked for',
      async (_, body, answer) => {
        await render();
        await typeEmail('ana@example.com');
        await click(button('Crear'));
        const asked = httpTesting.expectOne(sendCode);
        void TestBed.inject(Session).refresh();
        httpTesting.expectOne(session).flush(ana);
        await pass();

        asked.flush(body, answer);
        await pass();

        expect(code()).toBeNull();
        expect(text('.email')).toBe('ana@example.com');
        expect(alerts()).toEqual([]);
      },
    );

    it('folds the limit of codes once its wait is over', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(now);
      await render();
      await typeEmail('ana@example.com');
      await click(button('Crear'));
      httpTesting
        .expectOne(sendCode)
        .flush(
          { error: { code: 'RATE_LIMITED', message: 'x', details: [] } },
          { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '25' } },
        );
      await pass();
      expect(element().querySelector('.nav + .failure')).not.toBeNull();

      vi.advanceTimersByTime(25_000);
      await pass();

      expect(element().querySelector('.nav + .failure')).toBeNull();
    });

    it('holds each new code sent from the code step for the page', async () => {
      await render({
        code: { email: 'ana@example.com', resendAt: now - 5_000, sessionExpired: false },
      });

      await click(button('Reenviar código'));
      httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
      await pass();

      expect(code()).toEqual({
        email: 'ana@example.com',
        resendAt: now + 30_000,
        sessionExpired: false,
      });
    });
  });

  describe('with a session', () => {
    it('offers no Google: the event is the account’s shown', async () => {
      await render({ account: ana });

      expect(buttonNamed('Continuar con Google')).toBeUndefined();
    });

    it('offers "¿No eres tú? Cerrar sesión" under the email', async () => {
      await render({ account: ana });

      expect(text('.not-you')).toBe('¿No eres tú? Cerrar sesión');
      expect(emailField()).toBeNull();
    });

    it('asks for the session again when it opens, the first question unanswered, and shows its email', async () => {
      await render({ account: 'unanswered' });

      httpTesting.expectOne(session).flush(ana);
      await pass();

      expect(text('.not-you')).toBe('¿No eres tú? Cerrar sesión');
      expect(emailField()).toBeNull();
    });

    it('asks for the name of an account without one, not that typed before for another', async () => {
      await render({ name: 'Bea', nameFor: 'bea@example.com' });
      await codeSentTo('ana@example.com');

      await rightCodeOf(nameless);

      expect(nameField()?.value).toBe('');
    });

    it('signs out with it, keeps the step but the name typed, and asks for the email, the focus in it', async () => {
      await render({
        account: nameless,
        name: 'Bea',
        ending: { ...NO_ENDING, note: 'Cenamos en casa de Marta.' },
      });

      await click(button('Cerrar sesión'));
      httpTesting.expectOne(signOut).flush({ signedOut: true });
      await pass();

      expect(emailField()?.value).toBe('');
      expect(document.activeElement).toBe(emailField());
      expect(fixture.componentInstance.details().organizerName).toBe('');
      expect(ending()).toEqual({ ...NO_ENDING, note: 'Cenamos en casa de Marta.' });
      expect(TestBed.inject(Toaster).message()).toBe('Has cerrado sesión.');
    });

    it('sends a code to its email, saying so, when the session is found ended as "Crear" is pressed', async () => {
      await render({ account: ana });
      void TestBed.inject(Session).refresh();

      await click(button('Crear'));
      httpTesting.expectOne(session).flush(null);
      await pass();
      const request = httpTesting.expectOne(sendCode);
      expect(request.request.body).toEqual({ email: 'ana@example.com' });
      request.flush({ sent: true, resendAfterSeconds: 30 });
      await pass();

      httpTesting.expectNone(createRequest);
      expect(code()).toEqual({
        email: 'ana@example.com',
        resendAt: now + 30_000,
        sessionExpired: true,
      });
      expect(ending().email).toBe('ana@example.com');
      expect(alerts()).toEqual(['Tu sesión ha caducado.']);
      expect(sending).toEqual([true, false]);
    });

    it('says no more of an event that could not be created once signed out', async () => {
      await render({ account: ana });
      await click(button('Crear'));
      httpTesting.expectOne(createRequest).error(new ProgressEvent('error'));
      await pass();
      expect(alerts()).toEqual(['No se ha podido crear el evento. Inténtalo de nuevo.']);

      await click(button('Cerrar sesión'));
      httpTesting.expectOne(signOut).flush({ signedOut: true });
      await pass();

      expect(alerts()).toEqual([]);
    });

    it('stays signed in and says so when the session could not be ended', async () => {
      await render({ account: ana });

      await click(button('Cerrar sesión'));
      httpTesting.expectOne(signOut).flush(null, { status: 500, statusText: 'Server Error' });
      await pass();

      expect(text('.email')).toBe('ana@example.com');
      expect(TestBed.inject(Toaster).message()).toBe(
        'No se ha podido cerrar sesión. Inténtalo de nuevo.',
      );
    });

    it('says the event could not be created when a 401 leaves the session signed in', async () => {
      await render({ account: ana });

      await click(button('Crear'));
      httpTesting
        .expectOne(createRequest)
        .flush(
          { error: { code: 'UNAUTHENTICATED', message: 'x', details: [] } },
          { status: 401, statusText: 'Unauthorized' },
        );
      await pass();
      httpTesting.expectOne(session).flush(ana);
      await pass();

      httpTesting.expectNone(sendCode);
      expect(code()).toBeNull();
      expect(alerts()).toEqual(['No se ha podido crear el evento. Inténtalo de nuevo.']);
      expect(sending).toEqual([true, false]);
    });

    describe('that has no name, once it expired', () => {
      async function expired(): Promise<void> {
        await render({ account: nameless, name: 'Bea' });
        await click(button('Crear'));
        signedOutAnswer(httpTesting.expectOne(changeName));
        await pass();
        httpTesting.expectOne(session).flush(null);
        await pass();
        httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
        await pass();
      }

      it('gives it the name typed before, asking nothing more, and creates the event', async () => {
        await expired();
        expect(code()?.sessionExpired).toBe(true);

        await rightCodeOf(nameless);

        const naming = httpTesting.expectOne(changeName);
        expect(naming.request.body).toEqual({ name: 'Bea', ifStill: nameless });
        naming.flush({ ...ana, name: 'Bea' });
        await pass();
        httpTesting.expectOne(createRequest).flush(created);
        await pass();
        expect(createdEvents).toHaveLength(1);
      });

      it('asks for the name when another email is signed in instead, not the one typed before', async () => {
        await expired();
        await click(button('Cambiar email'));
        await codeSentTo('bea@example.com');

        await rightCodeOf({ ...nameless, email: 'bea@example.com' });

        expect(text('[role="status"]')).toBe('Código correcto. Solo falta tu nombre.');
        expect(nameField()?.value).toBe('');
      });
    });

    it('asks for the name of an account made anew once its session expired', async () => {
      await render({
        code: { email: 'ana@example.com', resendAt: now, sessionExpired: true },
      });

      await rightCodeOf(nameless);

      expect(text('[role="status"]')).toBe('Código correcto. Solo falta tu nombre.');
      expect(alerts()).toEqual([]);
    });

    it('sends a code to its email when the session expired, and asks for it, saying so', async () => {
      await render({ account: ana });

      await click(button('Crear'));
      httpTesting
        .expectOne(createRequest)
        .flush(
          { error: { code: 'UNAUTHENTICATED', message: 'x', details: [] } },
          { status: 401, statusText: 'Unauthorized' },
        );
      await pass();
      // Still on its way while the session is read again: the other steps stay closed.
      expect(sending).toEqual([true]);
      httpTesting.expectOne(session).flush(null);
      await pass();
      const request = httpTesting.expectOne(sendCode);
      expect(request.request.body).toEqual({ email: 'ana@example.com' });
      request.flush({ sent: true, resendAfterSeconds: 30 });
      await pass();

      expect(code()).toEqual({
        email: 'ana@example.com',
        resendAt: now + 30_000,
        sessionExpired: true,
      });
      expect(text('h2')).toBe('Escribe el código');
      expect(ending().email).toBe('ana@example.com');
      expect(alerts()).toEqual(['Tu sesión ha caducado.']);
      expect(sending).toEqual([true, false]);
    });

    it('shows the email field, the email in it, when the code for an expired session could not be sent', async () => {
      await render({ account: ana });

      await click(button('Crear'));
      httpTesting
        .expectOne(createRequest)
        .flush(
          { error: { code: 'UNAUTHENTICATED', message: 'x', details: [] } },
          { status: 401, statusText: 'Unauthorized' },
        );
      await pass();
      httpTesting.expectOne(session).flush(null);
      await pass();
      httpTesting
        .expectOne(sendCode)
        .flush(
          { error: { code: 'CODE_NOT_DELIVERED', message: 'x', details: [] } },
          { status: 502, statusText: 'Bad Gateway' },
        );
      await pass();

      expect(code()).toBeNull();
      expect(emailField()?.value).toBe('ana@example.com');
      expect(alerts()).toEqual(['No hemos podido enviarte el código. Inténtalo de nuevo.']);
    });

    it('sends the same event with the same key and another management token once signed out and in again', async () => {
      await render({ account: ana });
      await click(button('Crear'));
      const first = httpTesting.expectOne(createRequest);
      first.error(new ProgressEvent('error'));
      await pass();
      await click(button('Cerrar sesión'));
      httpTesting.expectOne(signOut).flush({ signedOut: true });
      await pass();
      await codeSentTo('ana@example.com');

      await rightCodeOf(ana);

      const again = httpTesting.expectOne(createRequest);
      expect(again.request.headers.get('X-Management-Token')).not.toBe(
        first.request.headers.get('X-Management-Token'),
      );
      expect(first.request.headers.get('Idempotency-Key')).toMatch(/^dR4fT0fC3n4D3v3r4n0_-1-/);
      expect(again.request.headers.get('Idempotency-Key')).toBe(
        first.request.headers.get('Idempotency-Key'),
      );
      again.flush(created);
      await pass();
    });

    describe('when it ends while "Crear" is on its way', () => {
      let otherTab: BroadcastChannel;

      beforeEach(() => {
        otherTab = new BroadcastChannel('qando.session');
      });

      afterEach(() => {
        otherTab.close();
        document.cookie = `${signedInMark}=; path=/; max-age=0`;
      });

      async function signOutInTheMenu(): Promise<void> {
        const signedOut = TestBed.inject(Session).signOut();
        httpTesting.expectOne(signOut).flush({ signedOut: true });
        await signedOut;
        await pass();
      }

      async function hearFromAnotherTab(message: 'signed-out' | 'expired'): Promise<void> {
        otherTab.postMessage(message);
        await vi.waitFor(() => {
          expect(TestBed.inject(Session).account()).toBeNull();
        });
        await pass();
      }

      async function nobodySignedInAnyMore(): Promise<void> {
        await pass();
        httpTesting.expectOne(session).flush(null);
        await pass();
      }

      /** `httpTesting.verify` fails a code sent. */
      function expectTheEmailAskedAnew(): void {
        expect(code()).toBeNull();
        expect(emailField()?.value).toBe('');
        expect(alerts()).toEqual([]);
        expect(sending).toEqual([true, false]);
        expect(createdEvents).toEqual([]);
      }

      async function anotherSignsInElsewhere(): Promise<void> {
        await hearFromAnotherTab('signed-out');
        httpTesting.expectOne(session).flush({ name: 'Bea', email: 'bea@example.com' });
        await pass();
      }

      it.each([
        { where: 'the account menu', end: signOutInTheMenu },
        { where: 'another tab, where another account signs in', end: anotherSignsInElsewhere },
      ])(
        'tells the page of the event created, its management link not kept, once signed out in $where',
        async ({ end }) => {
          document.cookie = `${signedInMark}=1; path=/`;
          await render({ account: ana });
          await click(button('Crear'));
          const request = httpTesting.expectOne(createRequest);

          await end();
          request.flush(created);
          await pass();

          expect(TestBed.inject(ManagementTokens).of(created.participationId)).toBeNull();
          expect(createdEvents).toHaveLength(1);
        },
      );

      it.each([
        { where: 'the account menu', end: signOutInTheMenu },
        { where: 'another tab', end: () => hearFromAnotherTab('signed-out') },
      ])(
        'sends no code for the event refused, and asks for the email, once signed out in $where',
        async ({ end }) => {
          await render({ account: ana });
          await click(button('Crear'));
          const request = httpTesting.expectOne(createRequest);

          await end();
          signedOutAnswer(request);
          await nobodySignedInAnyMore();

          expectTheEmailAskedAnew();
        },
      );

      it('sends no code either when the event is refused before the sign-out is answered', async () => {
        await render({ account: ana });
        await click(button('Crear'));
        const signedOut = TestBed.inject(Session).signOut();

        signedOutAnswer(httpTesting.expectOne(createRequest));
        await nobodySignedInAnyMore();
        httpTesting.expectOne(signOut).flush({ signedOut: true });
        await signedOut;
        await pass();

        expectTheEmailAskedAnew();
      });

      it('sends no code when the sign-out was asked just before "Crear"', async () => {
        await render({ account: ana });
        await click(button('Cerrar sesión'));
        const asked = httpTesting.expectOne(signOut);
        await click(button('Crear'));

        signedOutAnswer(httpTesting.expectOne(createRequest));
        await pass();
        const again = httpTesting.expectOne(session);
        asked.flush({ signedOut: true });
        await pass();
        again.flush(null);
        await pass();

        expectTheEmailAskedAnew();
      });

      it('sends no code while the sign-out asked in another tab is not answered', async () => {
        await render({ account: ana });
        await click(button('Crear'));
        const request = httpTesting.expectOne(createRequest);

        otherTab.postMessage('signing-out');
        await vi.waitFor(() => {
          expect(TestBed.inject(Session).signOuts()).toBe(1);
        });
        signedOutAnswer(request);
        await nobodySignedInAnyMore();

        expectTheEmailAskedAnew();
      });

      it('sends no code nor the event when the name was still being given', async () => {
        await render({ account: nameless, name: 'Ana' });
        await click(button('Crear'));
        const naming = httpTesting.expectOne(changeName);

        await signOutInTheMenu();
        naming.flush(ana);
        await nobodySignedInAnyMore();
        // The account named is asked for, then whether anybody is still signed in.
        httpTesting.expectOne(session).flush(null);
        await pass();

        expectTheEmailAskedAnew();
      });

      it('sends no code when it was still being asked who is signed in', async () => {
        await render({ account: ana });
        void TestBed.inject(Session).refresh();
        const asked = httpTesting.expectOne(session);
        await click(button('Crear'));

        await signOutInTheMenu();
        asked.flush(null);
        await pass();

        expectTheEmailAskedAnew();
      });

      it('sends no code to the email it held, "Crear" pressed before it was known who is signed in', async () => {
        document.cookie = `${signedInMark}=1; path=/`;
        await render({
          account: 'unanswered',
          ending: { ...NO_ENDING, email: 'ana@example.com' },
        });
        const asked = httpTesting.expectOne(session);
        await click(button('Crear'));
        document.cookie = `${signedInMark}=; path=/; max-age=0`;

        await hearFromAnotherTab('signed-out');
        asked.flush(null);
        await pass();

        expect(code()).toBeNull();
        expect(emailField()?.value).toBe('ana@example.com');
        expect(sending).toEqual([true, false]);
      });

      it('sends its code to the email typed, though another tab signs out meanwhile', async () => {
        await render({ account: null });
        await typeEmail('bea@example.com');
        void TestBed.inject(Session).refresh();
        await click(button('Crear'));

        await hearFromAnotherTab('signed-out');

        httpTesting.expectOne(session).flush(null);
        await pass();
        expect(httpTesting.expectOne(sendCode).request.body).toEqual({ email: 'bea@example.com' });
      });

      it('sends no code when the account was found only as "Crear" was pressed', async () => {
        await render({ account: null });
        await typeEmail('bea@example.com');
        void TestBed.inject(Session).refresh();
        await click(button('Crear'));
        httpTesting.expectOne(session).flush(ana);
        await pass();
        const request = httpTesting.expectOne(createRequest);

        await hearFromAnotherTab('signed-out');
        signedOutAnswer(request);
        await nobodySignedInAnyMore();

        expect(code()).toBeNull();
        expect(emailField()?.value).toBe('bea@example.com');
      });

      it('sends its code when another tab found that it had expired', async () => {
        await render({ account: ana });
        await click(button('Crear'));
        const request = httpTesting.expectOne(createRequest);

        await hearFromAnotherTab('expired');
        signedOutAnswer(request);
        await nobodySignedInAnyMore();
        httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
        await pass();

        expect(alerts()).toEqual(['Tu sesión ha caducado.']);
      });

      it('sends no code once the step has left the page, though it expired', async () => {
        await render({ account: ana });
        await click(button('Crear'));
        const request = httpTesting.expectOne(createRequest);

        fixture.destroy();
        signedOutAnswer(request);
        await settle();
        httpTesting.expectOne(session).flush(null);
        await settle();

        httpTesting.expectNone(sendCode);
      });
    });
  });
});
