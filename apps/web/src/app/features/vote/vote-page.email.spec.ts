import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import {
  type MyVote,
  type PublicEvent,
  type SignedInAccount,
  signedInMark,
} from '@qando/contracts';
import { rememberSignOut } from '../../core/auth/last-sign-out';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { Toaster } from '../../shared/ui/toast';
import { installTestScreen } from '../../../test/media-queries';
import { MyVotes } from './my-votes';
import { VotePage } from './vote-page';

const optionId = '6f1c2a0e-0000-4000-8000-000000000001';
const newOptionId = '6f1c2a0e-0000-4000-8000-000000000002';
const participationId = '6f1c2a0e-0000-4000-8000-0000000000aa';
const TOKEN = 'gnBC8IUdhskzM84pbChyLw';

const cenaConEmail: PublicEvent = {
  title: 'Cena de verano',
  organizerName: 'Pietro',
  note: null,
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  voterIdentity: 'verified',
  state: 'open',
  options: [{ id: optionId, dates: { kind: 'single', date: '2026-07-06' }, time: null }],
  confirmedOption: null,
};

const ana: SignedInAccount = { email: 'ana@example.com', name: 'Ana' };
const luis: SignedInAccount = { email: 'luis@example.com', name: 'Luis' };
const evasVote: MyVote = { name: 'Eva', votes: { [optionId]: 'unavailable' } };

const refusals = {
  wrongCode: { code: 'WRONG_CODE', attemptsLeft: 4 },
  closed: { code: 'VOTING_CLOSED' },
  cancelled: { code: 'EVENT_CANCELLED', title: 'Cena de verano' },
  notFound: { code: 'NOT_FOUND' },
  forbidden: { code: 'FORBIDDEN' },
  notConfirmed: { code: 'EMAIL_NOT_CONFIRMED' },
  alreadyVoted: { code: 'ALREADY_VOTED' },
  optionsChanged: { code: 'OPTIONS_CHANGED' },
  rateLimited: { code: 'RATE_LIMITED' },
  tokenTaken: { code: 'VALIDATION_FAILED', details: [{ code: 'VOTE_TOKEN_TAKEN' }] },
};

@Component({ template: '' })
class Blank {}

describe('VotePage, in an event that asks for the email', () => {
  let httpTesting: HttpTestingController;
  let fixture: ComponentFixture<VotePage>;

  beforeEach(() => {
    installTestScreen();
    localStorage.clear();
    sessionStorage.clear();
    configure();
  });

  function configure(): void {
    TestBed.configureTestingModule({
      imports: [VotePage],
      providers: [
        provideI18n(),
        provideRouter([{ path: '**', component: Blank }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    document.cookie = `${signedInMark}=; path=/; max-age=0`;
  });

  async function settle(): Promise<void> {
    // The answers settle promise chains that the fixture does not wait for; nor is it stable while
    // the page reads the event or the vote.
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  async function request(path: string, eventId = 'k3Jd9'): Promise<TestRequest> {
    await settle();
    return httpTesting.expectOne(`/api/public/events/${eventId}${path}`);
  }

  async function answer(
    path:
      '/voter-code' | '/voter-email' | '/account-vote' | '/participations' | '/participations/mine',
    body: object,
    status = 200,
  ): Promise<TestRequest['request']> {
    const asked = await request(path);
    asked.flush(body, { status, statusText: 'Answered' });
    await settle();
    return asked.request;
  }

  async function refuse(
    path: Parameters<typeof answer>[0] | '',
    status: number,
    error: { readonly code: string } = { code: 'INTERNAL_ERROR' },
  ): Promise<void> {
    const headers = status === 429 ? { 'Retry-After': '42' } : {};
    (await request(path)).flush(
      { error: { message: 'refused', details: [], ...error } },
      { status, statusText: 'Refused', headers },
    );
    await settle();
  }

  /** The browser takes the focus off a button that is off; here only another element can. */
  function loseFocus(): void {
    field('voter-name')?.focus();
    field('voter-name')?.blur();
  }

  async function signOutElsewhere(now: SignedInAccount | null = null): Promise<void> {
    const signingOut = TestBed.inject(Session).signOut();
    httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
    await signingOut;
    if (now) await signInElsewhere(now);
    await settle();
  }

  async function signInElsewhere(account: SignedInAccount, vote: MyVote | null = null) {
    void TestBed.inject(Session).refresh();
    httpTesting.expectOne('/api/auth/session').flush(account);
    await answer('/account-vote', { email: account.email, vote });
  }

  /** `vote`: what the browser holds; `accountVote`: what the account signed in has. */
  async function open({
    account = null,
    vote,
    accountVote = null,
    event = cenaConEmail,
  }: {
    account?: SignedInAccount | null;
    vote?: MyVote;
    accountVote?: MyVote | null;
    event?: PublicEvent;
  } = {}): Promise<void> {
    if (vote) localStorage.setItem('qando.voteToken.k3Jd9', TOKEN);
    fixture = TestBed.createComponent(VotePage);
    fixture.componentRef.setInput('eventId', 'k3Jd9');
    TestBed.tick();
    httpTesting.expectOne('/api/auth/session').flush(account);
    (await request('')).flush(event);
    if (vote) await answer('/participations/mine', vote);
    if (account && event.voterIdentity === 'verified') {
      await answer('/account-vote', { email: account.email, vote: accountVote });
    }
    await settle();
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(): string {
    return element().textContent.replace(/\s+/g, ' ').trim();
  }

  function button(name: RegExp): HTMLButtonElement {
    const found = Array.from(element().querySelectorAll('button')).find((candidate) =>
      name.test(candidate.getAttribute('aria-label') ?? candidate.textContent),
    );
    if (found === undefined) throw new Error(`No button named ${String(name)}`);
    return found;
  }

  async function press(name: RegExp): Promise<void> {
    button(name).click();
    await fixture.whenStable();
  }

  function field(id: 'voter-name' | 'voter-email' | 'sign-in-code'): HTMLInputElement | null {
    return element().querySelector(`#${id}`);
  }

  async function type(id: Parameters<typeof field>[0], value: string): Promise<void> {
    const input = field(id);
    if (!input) throw new Error(`No field ${id}`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function step(): string | undefined {
    return element().querySelector('.card')?.getAttribute('aria-label') ?? undefined;
  }

  function dayAnswer(): string | null {
    return button(/6 de julio/).getAttribute('aria-label');
  }

  function notice(): string | undefined {
    return element().querySelector('.notice')?.textContent.replace(/\s+/g, ' ').trim();
  }

  function card(): string | undefined {
    return element().querySelector('h1, h2')?.textContent.trim();
  }

  async function askCode(way: RegExp): Promise<void> {
    await type('voter-name', 'Eva');
    await type('voter-email', 'eva@example.com');
    await press(way);
    await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });
  }

  /** Of the account signed in, which has no vote; the day marked as one that does not suit. */
  async function toCalendar(): Promise<void> {
    await press(choose);
    await answer('/voter-email', { vote: null });
    await press(/6 de julio/);
  }

  async function sendConfirmed(): Promise<void> {
    await press(/Confirmar mis días/);
    await press(/Confirmar mi voto/);
  }

  const quick = /Me adapto/;
  const choose = /Quiero elegir/;

  it('sends a code once the way is chosen, and asks for it before any vote', async () => {
    await open();

    await type('voter-name', 'Eva');
    await type('voter-email', 'Eva@example.com');
    await press(quick);
    expect(button(quick).disabled).toBe(true);
    const code = await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });

    expect(code.body).toEqual({ email: 'eva@example.com' });
    expect(step()).toBe('paso 1');
    expect(element().querySelector('h1')?.textContent.trim()).toBe('Escribe el código');
    expect(text()).toContain('Te hemos enviado un código de 6 cifras a eva@example.com.');
    expect(button(/Reenviar código en/).disabled).toBe(true);
    expect(field('voter-email')).toBeNull();
  });

  it('sends the quick vote once the code is right, and gives no private link', async () => {
    await open();
    await askCode(quick);

    await type('sign-in-code', '482915');
    const confirmation = await answer('/voter-email', { vote: null });
    expect(confirmation.body).toEqual({ email: 'eva@example.com', code: '482915' });
    expect(text()).toContain('Comprobando…');
    const vote = await answer('/participations', { participationId }, 201);

    expect(vote.body).toEqual({ name: 'Eva', votes: { [optionId]: 'available' } });
    expect(vote.headers.get('x-vote-token')).toBe(confirmation.headers.get('x-vote-token'));
    expect(text()).toContain('¡Hecho!');
    expect(text()).toContain('escribe este mismo email y verás tu voto.');
    expect(element().querySelector('a[href*="my-vote"]')).toBeNull();
  });

  it('opens the calendar once the code is right, with nothing sent yet', async () => {
    await open();
    await askCode(choose);

    await type('sign-in-code', '482915');
    await answer('/voter-email', { vote: null });

    expect(step()).toBe('paso 2');
    expect(dayAnswer()).toBe('lunes, 6 de julio: Disponible');

    await sendConfirmed();
    const vote = await answer('/participations', { participationId }, 201);
    expect(vote.body).toEqual({ name: 'Eva', votes: { [optionId]: 'available' } });
    expect(text()).toContain('¡Hecho!');
  });

  it('shows the email confirmed, not the code, on going back to step 1', async () => {
    await open();
    await askCode(choose);
    await type('sign-in-code', '482915');
    await answer('/voter-email', { vote: null });
    await press(/6 de julio/);

    await press(/Volver al paso 1/);

    expect(field('sign-in-code')).toBeNull();
    expect(field('voter-email')).toBeNull();
    expect(field('voter-name')?.value).toBe('Eva');
    expect(text()).toContain('eva@example.com ¿No es tu email? Cambiar email');
    await press(choose);
    expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
  });

  it('says that the code is wrong where it is typed', async () => {
    await open();
    await askCode(quick);

    await type('sign-in-code', '111111');
    await refuse('/voter-email', 400, refusals.wrongCode);

    expect(text()).toContain('Código incorrecto. Te quedan 4 intentos.');
  });

  it('says that the code could not be checked, to try again', async () => {
    await open();
    await askCode(quick);

    await type('sign-in-code', '482915');
    await refuse('/voter-email', 500);

    expect(text()).toContain('No se ha podido comprobar el código.');
    await press(/Reintentar/);
    await answer('/voter-email', { vote: null });
    await answer('/participations', { participationId }, 201);
    expect(text()).toContain('¡Hecho!');
  });

  it('goes back to the email to correct it, the cursor in it', async () => {
    await open();
    await askCode(quick);

    await press(/Cambiar email/);

    expect(field('sign-in-code')).toBeNull();
    expect(field('voter-email')?.value).toBe('eva@example.com');
    expect(field('voter-name')?.value).toBe('Eva');
    expect(document.activeElement).toBe(field('voter-email'));
  });

  it('sends another code from the code step', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      await open();
      await askCode(quick);
      vi.advanceTimersByTime(31_000);
      await fixture.whenStable();

      await press(/Reenviar código/);
      const code = await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });

      expect(code.body).toEqual({ email: 'eva@example.com' });
      expect(button(/Reenviar código en/).disabled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says in step 1 that the code could not be sent, holding the choices for that email', async () => {
    await open();
    await type('voter-name', 'Eva');
    await type('voter-email', 'eva@example.com');

    await press(quick);
    await refuse('/voter-code', 429, refusals.rateLimited);

    expect(text()).toContain('Has pedido demasiados códigos. Podrás pedir otro en 42 s.');
    expect(button(quick).disabled).toBe(true);
    await type('voter-email', 'eva@example.org');
    expect(button(quick).disabled).toBe(false);
  });

  describe('when the email has a vote', () => {
    async function find(way: RegExp): Promise<void> {
      await open();
      await type('voter-name', 'Eva María');
      await type('voter-email', 'eva@example.com');
      await press(way);
      await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: evasVote });
    }

    it.each([quick, choose])('shows it in step 1 before anything is replaced (%s)', async (way) => {
      await find(way);

      expect(step()).toBe('paso 1');
      expect(notice()).toContain('Ya has votado con este email.');
      expect(field('voter-name')?.value).toBe('Eva');
      expect(field('sign-in-code')).toBeNull();
      expect(text()).toContain('eva@example.com ¿No es tu email?');
    });

    it('moves the focus to step 1, as the code’s field has gone', async () => {
      await find(quick);

      expect(document.activeElement).toBe(element().querySelector('.card'));
    });

    it('starts the calendar from its answers, and replaces it', async () => {
      await find(quick);

      await press(choose);
      expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
      await press(/6 de julio/);
      await sendConfirmed();
      const vote = await answer('/participations/mine', evasVote);

      expect(vote.method).toBe('PUT');
      expect(vote.body).toEqual({ name: 'Eva', votes: { [optionId]: 'available' } });
      expect(text()).toContain('Tu voto ha sido actualizado correctamente.');
    });

    it('replaces it by the quick vote once it has been seen', async () => {
      await find(quick);

      await press(quick);
      const vote = await answer('/participations/mine', evasVote);

      expect(vote.method).toBe('PUT');
      expect(text()).toContain('¡Hecho!');
    });
  });

  describe('for whoever is signed in', () => {
    it('starts from the name and the email of the account, and sends the vote with no code', async () => {
      await open({ account: ana });
      expect(field('voter-name')?.value).toBe('Ana');
      expect(field('voter-email')).toBeNull();
      expect(text()).toContain('ana@example.com ¿No eres tú? Cerrar sesión');

      await press(quick);
      const confirmation = await answer('/voter-email', { vote: null });
      expect(confirmation.body).toEqual({ email: 'ana@example.com' });
      const vote = await answer('/participations', { participationId }, 201);

      expect(vote.body).toEqual({ name: 'Ana', votes: { [optionId]: 'available' } });
      expect(text()).toContain('¡Hecho!');
    });

    it('opens the calendar at once too', async () => {
      await open({ account: ana });

      await press(choose);
      await answer('/voter-email', { vote: null });

      expect(step()).toBe('paso 2');
    });

    it('shows the vote it has, which the choice then replaces', async () => {
      await open({ account: ana, accountVote: { ...evasVote, name: 'Ana R.' } });
      expect(notice()).toContain('Ya has votado con este email.');
      expect(element().querySelector('[role="alert"]')).toBeNull();
      expect(field('voter-name')?.value).toBe('Ana R.');

      await press(choose);
      await answer('/voter-email', { vote: { ...evasVote, name: 'Ana R.' } });
      expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
      await sendConfirmed();

      const vote = await answer('/participations/mine', evasVote);
      expect(vote.method).toBe('PUT');
      expect(text()).toContain('¡Hecho!');
    });

    it.each([
      ['has another name', { ...evasVote, name: 'Ana' }, '/participations/mine'],
      ['was deleted', null, '/participations'],
    ] as const)('sends the name typed though its vote %s since', async (_how, now, path) => {
      await open({ account: ana, accountVote: { ...evasVote, name: 'Ana R.' } });
      await type('voter-name', 'Ana García');

      await press(quick);
      await answer('/voter-email', { vote: now });
      const vote = await answer(path, now ?? { participationId }, now ? 200 : 201);

      expect(vote.body).toMatchObject({ name: 'Ana García' });
    });

    it('shows the vote found only as the email is confirmed, before it is replaced', async () => {
      await open({ account: ana });

      await press(quick);
      await answer('/voter-email', { vote: evasVote });

      expect(notice()).toContain('Ya has votado con este email.');
      expect(element().querySelector('.notice')?.getAttribute('role')).toBe('alert');
      expect(field('voter-name')?.value).toBe('Eva');
      expect(button(quick).disabled).toBe(false);
    });

    it('is who votes where the browser holds the vote of somebody else', async () => {
      await open({ account: ana, vote: evasVote });

      expect(notice()).toBeUndefined();
      expect(field('voter-name')?.value).toBe('Ana');
      expect(text()).toContain('ana@example.com');
      expect(text()).not.toContain('Votar con otro email');

      await press(quick);
      await refuse('/voter-email', 400, refusals.tokenTaken);
      await answer('/voter-email', { vote: null });
      const sent = await answer('/participations', { participationId }, 201);
      expect(sent.headers.get('x-vote-token')).not.toBe(TOKEN);
      expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe(TOKEN);
    });

    it('sends a code when the session had ended', async () => {
      await open({ account: ana });

      await press(quick);
      await refuse('/voter-email', 401, { code: 'UNAUTHENTICATED' });
      httpTesting.expectOne('/api/auth/session').flush(null);
      await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });
      expect(text()).toContain('Te hemos enviado un código de 6 cifras a ana@example.com.');

      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      const sent = await answer('/participations', { participationId }, 201);
      expect(sent.body).toMatchObject({ name: 'Ana' });
    });

    it('says that its vote came too late when the session had ended and voting has closed', async () => {
      await open({ account: ana });
      await press(quick);
      await refuse('/voter-email', 401, { code: 'UNAUTHENTICATED' });
      httpTesting.expectOne('/api/auth/session').flush(null);
      await refuse('/voter-code', 409, refusals.closed);
      (await request('')).flush({ ...cenaConEmail, state: 'closed' });
      await settle();

      expect(text()).toContain('Tu voto no ha llegado a tiempo:');
    });

    it.each<[string, () => Promise<void>]>([
      ['as the code is asked for', () => refuse('/voter-code', 409, refusals.closed)],
      [
        'as the code is checked',
        async () => {
          await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });
          await type('sign-in-code', '482915');
          await refuse('/voter-email', 409, refusals.closed);
        },
      ],
    ])('says that the vote it had shown stands when voting has closed %s', async (_case, close) => {
      await open({ account: ana, accountVote: evasVote });
      await press(quick);
      await refuse('/voter-email', 401, { code: 'UNAUTHENTICATED' });
      httpTesting.expectOne('/api/auth/session').flush(null);

      await close();
      (await request('')).flush({ ...cenaConEmail, state: 'closed' });
      await settle();

      expect(text()).toContain('se mantiene el voto que enviaste antes');
    });

    it('is sent with the name corrected while its email was being confirmed', async () => {
      await open({ account: ana });
      await press(quick);

      await type('voter-name', 'Ana García');
      await answer('/voter-email', { vote: null });

      const sent = await answer('/participations', { participationId }, 201);
      expect(sent.body).toMatchObject({ name: 'Ana García' });
    });

    it('says that the email could not be confirmed', async () => {
      await open({ account: ana });

      await press(quick);
      await refuse('/voter-email', 500);

      expect(text()).toContain('No hemos podido confirmar tu email. Inténtalo de nuevo.');
      expect(button(quick).disabled).toBe(false);
    });

    it('says once voting has closed that the vote it has is registered', async () => {
      await open({
        account: ana,
        accountVote: evasVote,
        event: { ...cenaConEmail, state: 'closed' },
      });

      expect(text()).toContain('Tu voto quedó registrado.');
    });

    it('says that its vote came too late when voting closes as it is sent', async () => {
      await open({ account: ana, vote: evasVote });
      await press(quick);
      await refuse('/voter-email', 400, refusals.tokenTaken);
      await answer('/voter-email', { vote: null });
      await refuse('/participations', 409, refusals.closed);
      (await request('')).flush({ ...cenaConEmail, state: 'closed' });

      await answer('/account-vote', { email: ana.email, vote: null });

      expect(text()).toContain('Tu voto no ha llegado a tiempo');
    });

    it('is to confirm the email again when its vote was deleted meanwhile', async () => {
      await open({ account: ana, accountVote: evasVote });
      await press(quick);
      await answer('/voter-email', { vote: evasVote });
      await refuse('/participations/mine', 403, refusals.forbidden);
      await refuse('/participations', 403, refusals.notConfirmed);

      expect(notice()).toBe('Tu voto no se ha enviado. Vuelve a confirmar tu email para votar.');
      expect(text()).toContain('ana@example.com ¿No eres tú? Cerrar sesión');
      await press(quick);
      await answer('/voter-email', { vote: null });
      await answer('/participations', { participationId }, 201);
      expect(text()).toContain('¡Hecho!');
    });
  });

  describe('when whoever is signed in is not who votes', () => {
    async function signOutHere(answered = 200): Promise<void> {
      button(/Cerrar sesión/).click();
      const signingOut = httpTesting.expectOne('/api/auth/sign-out');
      signingOut.flush({ signedOut: true }, { status: answered, statusText: 'Answered' });
      await settle();
      await fixture.whenStable();
    }

    function toast(): string | null {
      return TestBed.inject(Toaster).message();
    }

    it('ends the session, and asks for the name and the email of who does', async () => {
      await open({ account: ana, accountVote: evasVote });

      await signOutHere();

      expect(TestBed.inject(Session).account()).toBeNull();
      expect(toast()).toBe('Has cerrado sesión.');
      expect(notice()).toBeUndefined();
      expect(field('voter-name')?.value).toBe('');
      expect(field('voter-email')?.value).toBe('');
      expect(document.activeElement).toBe(field('voter-name'));

      await askCode(choose);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      expect(dayAnswer()).toBe('lunes, 6 de julio: Disponible');
    });

    it('keeps the name typed over the account’s, and puts the cursor in the email', async () => {
      await open({ account: ana, accountVote: evasVote });
      await type('voter-name', 'Marcos');

      await signOutHere();

      expect(field('voter-name')?.value).toBe('Marcos');
      expect(document.activeElement).toBe(field('voter-email'));
    });

    it('sends no vote as the account’s while the session is being ended', async () => {
      await open({ account: ana, accountVote: evasVote });
      await type('voter-name', 'Marcos');

      await press(/Cerrar sesión/);

      expect(button(quick).disabled).toBe(true);
      expect(button(choose).disabled).toBe(true);
      httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
      await settle();
      await type('voter-email', 'marcos@example.com');
      expect(button(quick).disabled).toBe(false);
    });

    it('says that the session could not be ended, and stays as it was', async () => {
      await open({ account: ana });

      await signOutHere(500);

      expect(toast()).toBe('No se ha podido cerrar sesión. Inténtalo de nuevo.');
      expect(field('voter-name')?.value).toBe('Ana');
      expect(text()).toContain('ana@example.com ¿No eres tú? Cerrar sesión');
    });

    it.each<[string, MyVote | null]>([
      ['given another name', { ...evasVote, name: 'Ana Ruiz' }],
      ['deleted', null],
    ])('keeps no name of a vote that was %s on another device', async (_case, now) => {
      await open({ account: ana, accountVote: { ...evasVote, name: 'Ana R.' } });
      await press(choose);
      await answer('/voter-email', { vote: now });
      await press(/Volver al paso 1/);
      expect(field('voter-name')?.value).toBe('Ana R.');

      await signOutHere();

      expect(field('voter-name')?.value).toBe('');
    });

    it('goes back to the button when the session could not be ended', async () => {
      await open({ account: ana });
      const pressed = button(/Cerrar sesión/);
      pressed.focus();
      pressed.click();
      await settle();
      expect(pressed.disabled).toBe(true);
      loseFocus();

      httpTesting.expectOne('/api/auth/sign-out').flush({}, { status: 500, statusText: 'Failed' });
      await settle();
      await fixture.whenStable();

      expect(document.activeElement).toBe(pressed);
    });
  });

  describe('when the session is ended from the account menu', () => {
    const url = '/vote/k3Jd9';

    beforeEach(async () => {
      await TestBed.inject(Router).navigateByUrl(url);
    });

    async function signOutFromMenu(answered = 200): Promise<void> {
      const signingOut = TestBed.inject(SignOut).askFromMenu();
      httpTesting
        .expectOne('/api/auth/sign-out')
        .flush({ signedOut: true }, { status: answered, statusText: 'Answered' });
      await signingOut;
      await settle();
      await fixture.whenStable();
    }

    it('goes back from the calendar to step 1, the cursor in the name to give', async () => {
      await open({ account: luis });
      await toCalendar();

      await signOutFromMenu();

      expect(TestBed.inject(Router).url).toBe(url);
      expect(step()).toBe('paso 1');
      expect(field('voter-name')?.value).toBe('');
      expect(field('voter-email')?.value).toBe('');
      expect(document.activeElement).toBe(field('voter-name'));
    });

    it('sends no vote as the account’s while the session is being ended', async () => {
      await open({ account: luis });
      await toCalendar();
      await press(/Confirmar mis días/);

      const signingOut = TestBed.inject(SignOut).askFromMenu();
      await settle();

      expect(button(/Confirmar mi voto/).disabled).toBe(true);
      expect(button(/^\s*paso 1\s*$/).disabled).toBe(true);
      httpTesting.expectOne('/api/auth/sign-out').flush({}, { status: 500, statusText: 'Failed' });
      await signingOut;
      await settle();
      expect(step()).toBe('paso 2');
      expect(button(/Confirmar mi voto/).disabled).toBe(false);
    });

    it('stays on the step, with all that was marked, in an event that asks for no email', async () => {
      await open({ account: luis, event: { ...cenaConEmail, voterIdentity: 'named' } });
      await type('voter-name', 'Ana');
      await press(choose);
      await press(/6 de julio/);

      await signOutFromMenu();

      expect(TestBed.inject(Router).url).toBe(url);
      expect(step()).toBe('paso 2');
      expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
      expect(document.activeElement).toBe(element().querySelector('.card'));
      await press(/Volver al paso 1/);
      expect(field('voter-name')?.value).toBe('Ana');
    });

    it('stays while the event is on its way', async () => {
      fixture = TestBed.createComponent(VotePage);
      fixture.componentRef.setInput('eventId', 'k3Jd9');
      TestBed.tick();
      httpTesting.expectOne('/api/auth/session').flush(luis);

      const signingOut = TestBed.inject(SignOut).askFromMenu();
      httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
      await signingOut;
      (await request('')).flush(cenaConEmail);
      await settle();

      expect(TestBed.inject(Router).url).toBe(url);
      expect(step()).toBe('paso 1');
    });

    it.each<[string, () => Promise<void>]>([
      [
        'the vote is sent',
        async () => {
          await open({ account: luis });
          await toCalendar();
          await sendConfirmed();
          await answer('/participations', { participationId }, 201);
        },
      ],
      [
        'voting is closed',
        async () => {
          await open({ account: luis, event: { ...cenaConEmail, state: 'closed' } });
        },
      ],
      [
        'the event is found cancelled',
        async () => {
          await open({ account: luis });
          await press(quick);
          await refuse('/voter-email', 410, refusals.cancelled);
        },
      ],
      [
        'the event is not found',
        async () => {
          await open({ account: luis });
          await press(quick);
          await refuse('/voter-email', 404, refusals.notFound);
        },
      ],
    ])('goes to the home page once %s', async (_case, arrive) => {
      await arrive();

      await signOutFromMenu();

      expect(TestBed.inject(Router).url).toBe('/');
    });

    it('goes to the home page while the vote is on its way, as it may be stored', async () => {
      await open({ account: luis });
      await toCalendar();
      await sendConfirmed();
      const sending = await request('/participations');

      await signOutFromMenu();

      expect(TestBed.inject(Router).url).toBe('/');
      sending.flush({ participationId }, { status: 201, statusText: 'Created' });
      await settle();
    });

    it.each([
      ['stays while the email is being confirmed for the calendar', choose, url],
      ['goes to the home page while it is for the quick vote, sent next', quick, '/'],
    ])('%s', async (_case, way, left) => {
      await open({ account: luis });
      button(way).click();
      const confirming = await request('/voter-email');

      await signOutFromMenu();

      expect(TestBed.inject(Router).url).toBe(left);
      confirming.flush({ vote: null });
      await settle();
      expect(step()).toBe('paso 1');
    });

    describe('with the email of the account left still being confirmed', () => {
      async function leave(choice: RegExp, signingOut: () => Promise<void>): Promise<TestRequest> {
        await open({ account: luis });
        await press(choice);
        const left = httpTesting.expectOne('/api/public/events/k3Jd9/voter-email');
        await signingOut();
        await type('voter-name', 'Ana');
        await type('voter-email', 'ana@example.com');
        return left;
      }

      it.each<[string, RegExp, () => Promise<void>]>([
        ['from the menu', choose, signOutFromMenu],
        ['in another tab', choose, () => signOutElsewhere()],
        ['in another tab, to vote at once', quick, () => signOutElsewhere()],
      ])('asks for the next one at once, signed out %s', async (_case, choice, signingOut) => {
        const left = await leave(choice, signingOut);
        expect(field('voter-email')?.readOnly).toBe(false);
        await press(choose);
        left.flush({ vote: null });
        await settle();

        expect(button(choose).disabled).toBe(true);
        await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });
        expect(text()).toContain('Te hemos enviado un código de 6 cifras a ana@example.com.');
      });

      it('gives the focus back to the choice of the next one, once its own request fails', async () => {
        const left = await leave(choose, signOutFromMenu);
        button(choose).focus();
        await press(choose);
        loseFocus();
        left.flush({ vote: null });
        await settle();
        await fixture.whenStable();
        await refuse('/voter-code', 500);
        await fixture.whenStable();

        expect(document.activeElement).toBe(button(choose));
      });
    });

    it('keeps the focus on the page when the answer to the sign-out is lost', async () => {
      await open({ account: luis });
      button(choose).focus();
      await press(choose);
      loseFocus();
      const signingOut = TestBed.inject(SignOut).askFromMenu();
      await refuse('/voter-email', 401, { code: 'UNAUTHENTICATED' });
      httpTesting.expectOne('/api/auth/session').flush(null);
      await settle();
      httpTesting.expectOne('/api/auth/sign-out').flush({}, { status: 500, statusText: 'Failed' });
      await signingOut;
      await settle();
      await fixture.whenStable();

      expect(document.activeElement).not.toBe(document.body);
    });

    it('sends no code to the account left, refused before the sign-out is answered', async () => {
      await open({ account: luis });
      await press(choose);
      const signingOut = TestBed.inject(SignOut).askFromMenu();
      await refuse('/voter-email', 401, { code: 'UNAUTHENTICATED' });
      httpTesting.expectOne('/api/auth/session').flush(null);
      await settle();

      httpTesting.expectNone('/api/public/events/k3Jd9/voter-code');
      httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
      await signingOut;
      await settle();
      expect(step()).toBe('paso 1');
      expect(field('voter-email')?.value).toBe('');
      expect(button(choose).disabled).toBe(true);
    });

    it.each<[string, PublicEvent['voterIdentity']]>([
      ['with the email', 'verified'],
      ['without it', 'named'],
    ])('leaves the cursor where the person has put it meanwhile, %s', async (_case, identity) => {
      await open({ account: luis, event: { ...cenaConEmail, voterIdentity: identity } });
      const signingOut = TestBed.inject(SignOut).askFromMenu();
      await type('voter-name', 'Ana');
      field('voter-name')?.focus();

      httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
      await signingOut;
      await settle();
      await fixture.whenStable();

      expect(document.activeElement).toBe(field('voter-name'));
      expect(field('voter-name')?.value).toBe('Ana');
    });
  });

  it('asks for the email of whoever votes after the account that signed out, whatever vote the browser holds', async () => {
    await open({ vote: evasVote });
    expect(field('voter-email')).toBeNull();

    fixture.componentRef.setInput('signedOut', true);
    await fixture.whenStable();

    expect(field('voter-email')?.value).toBe('');
    expect(notice()).toBeUndefined();
  });

  describe('from a private link that was unread, with an account signed in', () => {
    beforeEach(async () => {
      TestBed.inject(MyVotes).claim('k3Jd9', TOKEN);
      fixture = TestBed.createComponent(VotePage);
      fixture.componentRef.setInput('eventId', 'k3Jd9');
      TestBed.tick();
      httpTesting.expectOne('/api/auth/session').flush(ana);
      (await request('')).flush({ ...cenaConEmail, voterIdentity: 'named' });
      await refuse('/participations/mine', 500);
      await type('voter-name', 'Eva');
      await press(quick);
    });

    it('sends nothing once it is found to hold no vote, and tells so', async () => {
      const told = vi.fn();
      fixture.componentInstance.unknownLink.subscribe(told);

      await refuse('/participations/mine', 403, { code: 'FORBIDDEN' });

      expect(notice()).toContain('No encontramos ningún voto con este enlace.');
      expect(told).toHaveBeenCalledOnce();
    });

    it('edits the vote it holds', async () => {
      await answer('/participations/mine', evasVote);
      const edit = await answer('/participations/mine', evasVote);

      expect(edit.method).toBe('PUT');
      expect(card()).toContain('¡Hecho!');
    });

    it('says that the vote could not be sent while it is still unread', async () => {
      await refuse('/participations/mine', 500);

      expect(text()).toContain('No se ha podido enviar tu voto');
    });
  });

  describe('the days marked, once the account signs out', () => {
    const marked = 'lunes, 6 de julio: No puedo';
    const unmarked = 'lunes, 6 de julio: Disponible';

    async function daysOfNext(vote: MyVote | null = null): Promise<string | null> {
      expect(step()).toBe('paso 1');
      await askCode(choose);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote });
      if (vote) await press(choose);
      return dayAnswer();
    }

    it('stay for whoever votes next', async () => {
      await open({ account: ana });
      await toCalendar();

      await signOutElsewhere();

      expect(await daysOfNext()).toBe(marked);
    });

    it('give way to those of the vote that the email typed next has', async () => {
      await open({ account: ana });
      await toCalendar();

      await signOutElsewhere();

      expect(await daysOfNext({ name: 'Eva', votes: { [optionId]: 'preferred' } })).toBe(
        'lunes, 6 de julio: Preferido',
      );
    });

    it('go when they started from the vote of the account', async () => {
      await open({ account: ana, accountVote: evasVote });
      await press(choose);
      await answer('/voter-email', { vote: evasVote });
      expect(dayAnswer()).toBe(marked);

      await signOutElsewhere();

      expect(await daysOfNext()).toBe(unmarked);
    });

    it.each<[string, () => Promise<unknown>]>([
      ['has sent them', () => answer('/participations', { participationId }, 201)],
      ['may have sent them, the answer lost', () => refuse('/participations', 500)],
    ])('go when the account %s', async (_case, answered) => {
      await open({ account: ana });
      await toCalendar();
      await sendConfirmed();
      await answered();

      await signOutElsewhere();

      expect(await daysOfNext()).toBe(unmarked);
    });

    it('go when the account was sending them', async () => {
      await open({ account: ana });
      await toCalendar();
      await sendConfirmed();
      const sending = await request('/participations');

      await signOutElsewhere();
      sending.flush({ participationId }, { status: 201, statusText: 'Created' });
      await settle();

      expect(await daysOfNext()).toBe(unmarked);
    });

    it('go when the account has sent another vote, of every day', async () => {
      await open({ account: ana });
      await toCalendar();
      await press(/Volver al paso 1/);
      await press(quick);
      await answer('/participations', { participationId }, 201);

      await signOutElsewhere();

      expect(await daysOfNext()).toBe(unmarked);
    });

    it.each<[string, () => Promise<unknown>]>([
      ['has sent them', () => answer('/participations', { participationId }, 201)],
      ['may have sent them, the answer lost', () => refuse('/participations', 500)],
    ])(
      'go when the account %s, though another vote is sent before they are seen',
      async (_case, answered) => {
        await open({ account: ana });
        await toCalendar();
        await sendConfirmed();
        await answered();
        await signOutElsewhere();
        await askCode(quick);
        await type('sign-in-code', '482915');
        await answer('/voter-email', { vote: null });
        await refuse('/participations', 500);

        await press(choose);

        expect(dayAnswer()).toBe(unmarked);
      },
    );

    describe('with a send refused by the limit of requests, which stores nothing', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it.each([
        ['stay', false, marked],
        ['go when the answer to one before was lost', true, unmarked],
      ])('%s', async (_case, lost, left) => {
        await open({ account: ana });
        await toCalendar();
        await press(/Confirmar mis días/);
        await press(/Confirmar mi voto/);
        if (lost) {
          await refuse('/participations', 500);
          await press(/Confirmar mi voto/);
        }
        await refuse('/participations', 429, refusals.rateLimited);

        await signOutElsewhere();
        vi.advanceTimersByTime(42_000);
        await settle();

        expect(await daysOfNext()).toBe(left);
      });
    });

    it('go when the vote they started from was deleted on request meanwhile', async () => {
      await open({ account: ana, accountVote: evasVote });
      await press(choose);
      await answer('/voter-email', { vote: evasVote });
      await sendConfirmed();
      await refuse('/participations/mine', 403, refusals.forbidden);
      await refuse('/participations', 403, refusals.notConfirmed);

      await signOutElsewhere();

      expect(await daysOfNext()).toBe(unmarked);
    });

    it('stay when they are marked on the options that replaced those sent', async () => {
      await open({ account: ana });
      await toCalendar();
      await sendConfirmed();
      await refuse('/participations', 409, refusals.optionsChanged);
      (await request('')).flush({
        ...cenaConEmail,
        options: [{ ...cenaConEmail.options[0], id: newOptionId }],
      });
      await settle();
      expect(dayAnswer()).toBe(unmarked);
      await press(/6 de julio/);

      await signOutElsewhere();

      expect(await daysOfNext()).toBe(marked);
    });

    it('go as another account signs in', async () => {
      await open({ account: ana });
      await toCalendar();

      await signOutElsewhere(luis);
      await press(choose);
      await answer('/voter-email', { vote: null });

      expect(dayAnswer()).toBe(unmarked);
    });
  });

  describe('when somebody signs in or out in another tab', () => {
    it('keeps nothing of the account signed out', async () => {
      await open({ account: ana });

      await signOutElsewhere();

      expect(field('voter-name')?.value).toBe('');
      expect(field('voter-email')?.value).toBe('');
    });

    it('keeps the name typed over the account’s as it signs out', async () => {
      await open({ account: ana });
      await type('voter-name', 'Ana María');

      await signOutElsewhere();

      expect(field('voter-name')?.value).toBe('Ana María');
    });

    it('leaves the cursor in the name being written as the account signs out', async () => {
      await open({ account: ana });
      await type('voter-name', 'Ana María');
      const before = field('voter-name');
      before?.focus();

      await signOutElsewhere();
      await fixture.whenStable();

      expect(field('voter-name')).not.toBe(before);
      expect(document.activeElement).toBe(field('voter-name'));
    });

    it('asks for the email of whoever comes next, not for the vote the browser holds', async () => {
      await open({ account: ana, vote: evasVote });
      await type('voter-name', 'Ana María');

      await signOutElsewhere();

      expect(notice()).toBeUndefined();
      expect(field('voter-name')?.value).toBe('Ana María');
      expect(field('voter-email')?.value).toBe('');
    });

    it('goes back from the calendar to step 1 as the account signs out', async () => {
      await open({ account: ana });
      await toCalendar();

      await signOutElsewhere();

      expect(step()).toBe('paso 1');
      expect(field('voter-name')?.value).toBe('');
    });

    it('goes back to step 1 for the account signed in instead', async () => {
      await open({ account: ana });
      await type('voter-name', 'Ana María');
      await press(choose);
      await answer('/voter-email', { vote: null });

      await signOutElsewhere(luis);

      expect(step()).toBe('paso 1');
      expect(field('voter-name')?.value).toBe('Luis');
      expect(text()).toContain('luis@example.com');
    });

    it('asks no more for the code of whoever was voting, and starts from the account', async () => {
      await open();
      await askCode(quick);

      await signInElsewhere(ana, { ...evasVote, name: 'Ana R.' });

      expect(field('sign-in-code')).toBeNull();
      expect(field('voter-name')?.value).toBe('Ana R.');
      expect(notice()).toContain('Ya has votado con este email.');
    });

    it('sends no vote for a code confirmed as an account signs in', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      const confirmation = await request('/voter-email');

      await signInElsewhere(ana);
      confirmation.flush({ vote: null });
      await settle();

      expect(step()).toBe('paso 1');
      expect(field('voter-name')?.value).toBe('Ana');
    });

    it('sends no vote for an email confirmed as the account signs out, and forgets its name', async () => {
      await open({ account: ana });
      await press(quick);
      const confirmation = await request('/voter-email');

      await signOutElsewhere();
      confirmation.flush({ vote: null });
      await settle();

      expect(step()).toBe('paso 1');
      expect(field('voter-name')?.value).toBe('');
      expect(field('voter-email')?.value).toBe('');
    });

    it('keeps the name typed over the account’s as it signs out with a choice on its way', async () => {
      await open({ account: ana });
      await type('voter-name', 'Marcos');
      await press(quick);
      const confirmation = await request('/voter-email');

      await signOutElsewhere();
      confirmation.flush({ vote: null });
      await settle();

      expect(field('voter-name')?.value).toBe('Marcos');
    });

    it('goes back to no calendar as the options are found replaced', async () => {
      await open({ account: ana });
      await press(choose);
      await answer('/voter-email', { vote: null });
      await sendConfirmed();
      await refuse('/participations', 409, refusals.optionsChanged);
      const reading = await request('');

      await signOutElsewhere();
      reading.flush(cenaConEmail);
      await settle();

      expect(step()).toBe('paso 1');
      expect(notice()).toBeUndefined();
      expect(field('voter-name')?.value).toBe('');
    });

    it('shows nobody else that the vote of whoever was voting was sent', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      const sending = await request('/participations');

      await signInElsewhere(ana);
      sending.flush({ participationId }, { status: 201, statusText: 'Created' });
      await settle();

      expect(text()).not.toContain('¡Hecho!');
      expect(field('voter-name')?.value).toBe('Ana');
    });

    it('goes back from the thank-you screen to step 1', async () => {
      await open({ account: ana });
      await press(quick);
      await answer('/voter-email', { vote: null });
      await answer('/participations', { participationId }, 201);
      expect(text()).toContain('¡Hecho!');

      await signOutElsewhere();

      expect(step()).toBe('paso 1');
      expect(field('voter-email')?.value).toBe('');
    });

    it('tells nobody else that a vote was sent from another device', async () => {
      await open({ account: ana });
      await press(quick);
      await answer('/voter-email', { vote: null });
      await refuse('/participations', 409, refusals.alreadyVoted);
      const reading = await request('/participations/mine');

      await signOutElsewhere();
      reading.flush({}, { status: 403, statusText: 'Forbidden' });
      await settle();

      expect(text()).not.toContain('No se ha podido enviar tu voto.');
      expect(field('voter-name')?.value).toBe('');
    });

    it('tells nobody else, on the closed card, that the changes came too late', async () => {
      await open({ account: ana, accountVote: evasVote });
      await press(quick);
      await answer('/voter-email', { vote: evasVote });
      await refuse('/participations/mine', 409, refusals.closed);
      (await request('')).flush({ ...cenaConEmail, state: 'closed' });
      await settle();
      expect(text()).toContain('Tus cambios no han llegado a tiempo:');

      await signOutElsewhere();

      expect(text()).toContain('Votación cerrada');
      expect(text()).not.toContain('Tus cambios');
    });

    it('tells nobody else that a vote could not be sent, once it had said so', async () => {
      await open({ account: ana });
      await press(quick);
      await answer('/voter-email', { vote: null });
      await refuse('/participations', 500);
      expect(text()).toContain('No se ha podido enviar tu voto.');

      await signOutElsewhere(luis);

      expect(text()).not.toContain('No se ha podido enviar tu voto.');
    });

    it('tells nobody else that the vote of the account signed out could not be sent', async () => {
      await open({ account: ana });
      await press(quick);
      await answer('/voter-email', { vote: null });
      const sending = await request('/participations');

      await signOutElsewhere();
      sending.flush({}, { status: 500, statusText: 'Failed' });
      await settle();

      expect(text()).not.toContain('No se ha podido enviar tu voto.');
      expect(field('voter-name')?.value).toBe('');
    });
  });

  describe('while it is not known who is signed in', () => {
    async function openUnanswered(event: PublicEvent): Promise<TestRequest> {
      fixture = TestBed.createComponent(VotePage);
      fixture.componentRef.setInput('eventId', 'k3Jd9');
      TestBed.tick();
      const session = httpTesting.expectOne('/api/auth/session');
      (await request('')).flush(event);
      await settle();
      return session;
    }

    it('waits for the account where the browser is marked as signed in', async () => {
      document.cookie = `${signedInMark}=1; path=/`;
      const session = await openUnanswered(cenaConEmail);
      expect(text()).toBe('Cargando…');

      session.flush(ana);
      await answer('/account-vote', { email: ana.email, vote: null });

      expect(field('voter-name')?.value).toBe('Ana');
    });

    it('waits for nothing without the mark', async () => {
      const session = await openUnanswered(cenaConEmail);

      expect(field('voter-email')).not.toBeNull();
      session.flush(null);
    });

    it('waits for nothing in an event that does not ask for the email', async () => {
      document.cookie = `${signedInMark}=1; path=/`;
      const session = await openUnanswered({ ...cenaConEmail, voterIdentity: 'named' });

      expect(field('voter-name')).not.toBeNull();
      session.flush(ana);
      await settle();
      expect(field('voter-name')?.value).toBe('');
      expect(text()).not.toContain('ana@example.com');
    });
  });

  describe('when this browser holds a vote', () => {
    it('shows it, and edits it with no email', async () => {
      await open({ vote: evasVote });

      expect(notice()).toContain('Ya has votado.');
      expect(field('voter-name')?.value).toBe('Eva');
      expect(field('voter-email')).toBeNull();

      await press(quick);
      const vote = await answer('/participations/mine', evasVote);
      expect(vote.method).toBe('PUT');
      expect(text()).toContain('¡Hecho!');
    });

    it('starts anew to vote with another email', async () => {
      await open({ vote: evasVote });
      await type('voter-name', 'Eva María');

      await press(/Votar con otro email/);

      expect(notice()).toBeUndefined();
      expect(field('voter-name')?.value).toBe('');
      expect(field('voter-email')?.value).toBe('');
      await askCode(choose);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      expect(dayAnswer()).toBe('lunes, 6 de julio: Disponible');
    });

    it('asks for the email again, all else kept, when its vote was deleted meanwhile', async () => {
      await open({ vote: evasVote });
      await type('voter-name', 'Eva María');
      await press(choose);
      expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
      await sendConfirmed();
      await refuse('/participations/mine', 403, refusals.forbidden);
      await refuse('/participations', 403, refusals.notConfirmed);

      expect(step()).toBe('paso 1');
      expect(notice()).toBe('Tu voto no se ha enviado. Vuelve a confirmar tu email para votar.');
      expect(field('voter-name')?.value).toBe('Eva María');
      expect(field('voter-email')?.value).toBe('');

      await type('voter-email', 'eva@example.com');
      await press(choose);
      await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
      await press(/Volver al paso 1/);
      expect(notice()).toBeUndefined();
    });
  });

  describe('once the email is confirmed', () => {
    async function confirm(way: RegExp): Promise<void> {
      await open();
      await askCode(way);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
    }

    it('says in step 1 that the vote could not be sent, and sends it again with no code', async () => {
      await confirm(quick);
      await refuse('/participations', 500);

      expect(field('sign-in-code')).toBeNull();
      expect(text()).toContain('No se ha podido enviar tu voto. Inténtalo de nuevo.');
      await press(quick);
      expect(text()).not.toContain('No se ha podido enviar tu voto.');
      await answer('/participations', { participationId }, 201);
      expect(text()).toContain('¡Hecho!');
    });

    it('shows the new options in step 1 when they were replaced', async () => {
      await confirm(quick);
      await refuse('/participations', 409, refusals.optionsChanged);
      const option = { id: newOptionId, dates: { kind: 'single', date: '2026-07-07' }, time: null };
      (await request('')).flush({ ...cenaConEmail, options: [option] });
      await settle();
      await fixture.whenStable();

      expect(notice()).toContain('Las opciones han cambiado');
      expect(field('sign-in-code')).toBeNull();
    });

    it('keeps the email read, to confirm it again, when it is confirmed no more', async () => {
      await confirm(quick);
      await refuse('/participations', 403, refusals.notConfirmed);

      expect(notice()).toContain('Tu voto no se ha enviado.');
      expect(field('voter-email')?.value).toBe('eva@example.com');
    });

    it('shows the vote sent from another device since, before it is replaced', async () => {
      await confirm(choose);
      await sendConfirmed();
      await refuse('/participations', 409, refusals.alreadyVoted);
      await answer('/participations/mine', evasVote);

      expect(step()).toBe('paso 1');
      expect(notice()).toContain('Ya has votado con este email.');
      expect(field('voter-name')?.value).toBe('Eva');
      await press(choose);
      expect(dayAnswer()).toBe('lunes, 6 de julio: No puedo');
    });

    it('asks for the email again when that vote cannot be read', async () => {
      await confirm(choose);
      await sendConfirmed();
      await refuse('/participations', 409, refusals.alreadyVoted);
      await refuse('/participations/mine', 500);

      expect(step()).toBe('paso 1');
      expect(field('voter-email')?.value).toBe('eva@example.com');
      expect(text()).toContain('No se ha podido enviar tu voto. Inténtalo de nuevo.');

      await press(quick);
      await refuse('/voter-code', 500);
      expect(text()).not.toContain('No se ha podido enviar tu voto.');
    });
  });

  describe('when the event has changed since the page was opened', () => {
    async function pressed(): Promise<void> {
      await open();
      await type('voter-name', 'Eva');
      await type('voter-email', 'eva@example.com');
      await press(quick);
    }

    it('says that voting is closed as the code is asked for', async () => {
      await pressed();
      await refuse('/voter-code', 409, refusals.closed);
      (await request('')).flush({ ...cenaConEmail, state: 'closed' });
      await settle();
      await fixture.whenStable();

      expect(text()).toContain('Tu voto no ha llegado a tiempo:');
      expect(field('voter-email')).toBeNull();
    });

    it('says that this vote came too late, whatever vote the browser holds of another', async () => {
      await open({ vote: evasVote });
      await press(/Votar con otro email/);
      await type('voter-name', 'Luis');
      await type('voter-email', 'luis@example.com');
      await press(quick);
      await refuse('/voter-code', 409, refusals.closed);
      (await request('')).flush({ ...cenaConEmail, state: 'closed' });
      await settle();
      await fixture.whenStable();

      expect(text()).toContain('Tu voto no ha llegado a tiempo:');
    });

    it('says that it was cancelled as the code is asked for', async () => {
      await pressed();
      await refuse('/voter-code', 410, refusals.cancelled);

      expect(text()).toContain('Este evento ha sido cancelado.');
    });

    it('says that it does not exist as the code is asked for', async () => {
      await pressed();
      await refuse('/voter-code', 404, refusals.notFound);

      expect(card()).toBe('Página no encontrada');
    });

    it('says that it was cancelled as the code is checked', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      await refuse('/voter-email', 410, refusals.cancelled);

      expect(text()).toContain('Este evento ha sido cancelado.');
    });
  });

  describe('when the page is loaded again while its code is waited for', () => {
    async function reload(state: Parameters<typeof open>[0] = {}): Promise<void> {
      TestBed.resetTestingModule();
      configure();
      await open(state);
    }

    it('still asks for it, and sends the vote as it was chosen', async () => {
      await open();
      await askCode(quick);

      await reload();
      expect(text()).toContain('Te hemos enviado un código de 6 cifras a eva@example.com.');
      expect(text()).toMatch(/Reenviar código en (30|29) s/);

      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      const sent = await answer('/participations', { participationId }, 201);
      expect(sent.body).toMatchObject({ name: 'Eva', votes: { [optionId]: 'available' } });
    });

    it('takes the right code again after its answer was lost', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      const lost = await request('/voter-email');
      lost.error(new ProgressEvent('error'));
      await settle();

      await reload();
      await type('sign-in-code', '482915');
      const again = await answer('/voter-email', { vote: null });

      expect(again.headers.get('x-vote-token')).toBe(lost.request.headers.get('x-vote-token'));
      await answer('/participations', { participationId }, 201);
    });

    it('is of the voter who asked for it, not of the vote the browser holds', async () => {
      await open({ vote: evasVote });
      await press(/Votar con otro email/);
      await type('voter-name', 'Luis');
      await type('voter-email', 'luis@example.com');
      await press(choose);
      await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });

      await reload({ vote: evasVote });
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      await sendConfirmed();

      const sent = await answer('/participations', { participationId }, 201);
      expect(sent.body).toEqual({ name: 'Luis', votes: { [optionId]: 'available' } });
    });

    it('shows the vote the email has, with its name', async () => {
      await open();
      await type('voter-name', 'Eva María');
      await type('voter-email', 'eva@example.com');
      await press(quick);
      await answer('/voter-code', { sent: true, resendAfterSeconds: 30 });

      await reload();
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: evasVote });

      expect(text()).toContain('Ya has votado con este email.');
      expect(field('voter-name')?.value).toBe('Eva');
    });

    it('asks for it no more once an account has signed in', async () => {
      await open();
      await askCode(quick);

      await reload({ account: ana });

      expect(field('sign-in-code')).toBeNull();
      expect(field('voter-name')?.value).toBe('Ana');
      expect(text()).toContain('ana@example.com');
    });

    it('goes back to the name and the email to correct it', async () => {
      await open();
      await askCode(quick);

      await reload();
      await press(/Cambiar email/);

      expect(field('voter-name')?.value).toBe('Eva');
      expect(field('voter-email')?.value).toBe('eva@example.com');
    });

    it('waits for what is left since the last code was sent', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      try {
        await open();
        await askCode(quick);
        vi.advanceTimersByTime(31_000);
        await fixture.whenStable();
        await press(/Reenviar código/);
        await answer('/voter-code', { sent: true, resendAfterSeconds: 60 });
        vi.advanceTimersByTime(20_000);

        await reload();
        expect(text()).toContain('Reenviar código en 40 s');

        vi.advanceTimersByTime(600_000);
        await reload();
        expect(button(/Reenviar código/).textContent.trim()).toBe('Reenviar código');
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps no code sent again once the email was to be corrected', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      try {
        await open();
        await askCode(quick);
        vi.advanceTimersByTime(31_000);
        await fixture.whenStable();
        await press(/Reenviar código/);
        const another = await request('/voter-code');
        await press(/Cambiar email/);
        another.flush({ sent: true, resendAfterSeconds: 30 });
        await settle();

        await reload();

        expect(field('sign-in-code')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each<[string, () => Promise<void>]>([
      [
        'the code was right',
        async () => {
          await type('sign-in-code', '482915');
          await answer('/voter-email', { vote: evasVote });
        },
      ],
      ['the email was to be corrected', () => press(/Cambiar email/)],
      [
        'the event was cancelled',
        async () => {
          await type('sign-in-code', '482915');
          await refuse('/voter-email', 410, refusals.cancelled);
        },
      ],
      [
        'somebody signed out of this browser',
        () => {
          rememberSignOut();
          return Promise.resolve();
        },
      ],
    ])('asks for none once %s', async (_when, act) => {
      await open();
      await askCode(quick);
      await act();
      localStorage.removeItem('qando.voteToken.k3Jd9');

      await reload();

      expect(field('sign-in-code')).toBeNull();
      expect(field('voter-name')?.value).toBe('');
      expect(field('voter-email')?.value).toBe('');
    });
  });

  it('moves the focus to step 1 when the choice that still holds it is off', async () => {
    await open({ vote: evasVote });
    button(quick).focus();
    await press(quick);
    await refuse('/participations/mine', 403, refusals.forbidden);
    await refuse('/participations', 403, refusals.notConfirmed);

    expect(button(quick).disabled).toBe(true);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('paso 1');
  });

  // A failure would be a rejection that nobody handles, which fails the run.
  it('fails at nothing when the page is left with a vote on its way', async () => {
    await open({ vote: evasVote });
    await press(quick);
    const vote = await request('/participations/mine');

    fixture.destroy();
    vote.flush(evasVote);
    await settle();

    expect(vote.request.method).toBe('PUT');
  });

  describe('when the route goes to another event', () => {
    async function goToPadel(): Promise<void> {
      fixture.componentRef.setInput('eventId', 'm8Qz2');
      TestBed.tick();
      (await request('', 'm8Qz2')).flush({ ...cenaConEmail, title: 'Pádel' });
      await settle();
    }

    it('shows its first step, not the code of this one', async () => {
      await open();
      await askCode(quick);

      await goToPadel();

      expect(card()).toBe('Pádel');
      expect(field('sign-in-code')).toBeNull();
      expect(field('voter-email')?.value).toBe('');
    });

    it('asks for no code sent late for this one', async () => {
      await open();
      await type('voter-name', 'Eva');
      await type('voter-email', 'eva@example.com');
      await press(quick);
      const code = await request('/voter-code');

      await goToPadel();
      code.flush({ sent: true, resendAfterSeconds: 30 });
      await settle();

      expect(card()).toBe('Pádel');
      expect(field('sign-in-code')).toBeNull();
    });

    it('asks for no code there as the session of this one is found ended', async () => {
      await open({ account: ana });
      await press(quick);
      const confirmation = await request('/voter-email');

      await goToPadel();
      confirmation.flush({}, { status: 401, statusText: 'Unauthorized' });
      (await request('/account-vote', 'm8Qz2')).flush({ email: ana.email, vote: null });
      await settle();

      httpTesting.expectNone('/api/public/events/m8Qz2/voter-code');
      httpTesting.expectNone('/api/public/events/k3Jd9/voter-code');
    });

    it('leaves the focus where it is when a vote of this one is answered late', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      const vote = await request('/participations');

      await goToPadel();
      field('voter-name')?.focus();
      vote.flush({ participationId }, { status: 201, statusText: 'Created' });
      await settle();
      await fixture.whenStable();

      expect(document.activeElement).toBe(field('voter-name'));
    });

    it('sends no vote for an email of this one confirmed late', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      const confirmation = await request('/voter-email');

      await goToPadel();
      confirmation.flush({ vote: null });
      await settle();

      expect(card()).toBe('Pádel');
    });

    it('leaves it alone when a vote of this one is refused late', async () => {
      await open({ vote: evasVote });
      await press(quick);
      await refuse('/participations/mine', 403, refusals.forbidden);
      const vote = await request('/participations');

      await goToPadel();
      vote.flush(
        { error: { message: 'refused', details: [], ...refusals.notConfirmed } },
        { status: 403, statusText: 'Forbidden' },
      );
      await settle();

      expect(notice()).toBeUndefined();
    });

    it('reads no vote for it when a vote of this one had been sent from another device', async () => {
      await open();
      await askCode(quick);
      await type('sign-in-code', '482915');
      await answer('/voter-email', { vote: null });
      const vote = await request('/participations');

      await goToPadel();
      vote.flush(
        { error: { message: 'refused', details: [], ...refusals.alreadyVoted } },
        { status: 409, statusText: 'Conflict' },
      );
      await settle();

      expect(card()).toBe('Pádel');
      expect(text()).not.toContain('No se ha podido enviar tu voto.');
    });
  });
});
