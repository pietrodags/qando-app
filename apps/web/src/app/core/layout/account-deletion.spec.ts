import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ApplicationRef, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { literalValues } from '../../../styles/token-usage';
import { Toaster } from '../../shared/ui/toast';
import { ManagementTokens } from '../auth/management-tokens';
import { Session } from '../auth/session';
import { provideI18n } from '../i18n/provide-i18n';
import { AccountDeletion } from './account-deletion';
import deletionStyles from './account-deletion.scss' with { loader: 'text' };

@Component({ template: '' })
class Blank {}

@Component({
  imports: [AccountDeletion],
  template: `
    @if (shown()) {
      <app-account-deletion email="ana@example.com" (closed)="shown.set(false)" />
    }
  `,
})
class Menu {
  readonly shown = signal(true);
}

const ana = { name: 'Ana', email: 'ana@example.com' };
const sendCode = { method: 'POST', url: '/api/me/deletion-code' };
const deletion = { method: 'POST', url: '/api/me/deletion' };

describe('AccountDeletion', () => {
  let fixture: ComponentFixture<AccountDeletion>;
  let httpTesting: HttpTestingController;
  let closings: number;

  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom has no modal dialogs: these stand for the browser's, closing with a `close` event.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({
      imports: [AccountDeletion],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    closings = 0;
  });

  afterEach(() => {
    httpTesting.verify();
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    localStorage.clear();
  });

  async function pass(ms = 0): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.inject(ApplicationRef).tick();
    fixture.detectChanges();
  }

  async function render(): Promise<void> {
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(ana);
    await vi.advanceTimersByTimeAsync(0);
    await TestBed.inject(Router).navigateByUrl('/my-events');
    fixture = TestBed.createComponent(AccountDeletion);
    fixture.componentRef.setInput('email', 'ana@example.com');
    fixture.componentInstance.closed.subscribe(() => {
      closings += 1;
    });
    await pass();
  }

  function dialog(): HTMLDialogElement {
    return (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
  }

  function button(name: string): HTMLButtonElement {
    return [...dialog().querySelectorAll<HTMLButtonElement>('button')].find(
      (candidate) => candidate.textContent.trim() === name,
    )!;
  }

  function buttons(): string[] {
    return [...dialog().querySelectorAll('button')].map((each) => each.textContent.trim());
  }

  function texts(selector: string): string[] {
    return [...dialog().querySelectorAll(selector)].map((each) =>
      each.textContent.replace(/\s+/g, ' ').trim(),
    );
  }

  async function codeSent(resendAfterSeconds = 30): Promise<void> {
    button('Enviar código').click();
    await pass();
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds });
    await pass();
  }

  function field(): HTMLInputElement {
    return dialog().querySelector<HTMLInputElement>('input')!;
  }

  async function type(code: string): Promise<void> {
    field().value = code;
    field().dispatchEvent(new Event('input'));
    await pass();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(deletionStyles)).toEqual([]);
  });

  it('asks first: what goes with the account, and that a code will be sent to its email', async () => {
    await render();

    expect(dialog().hasAttribute('open')).toBe(true);
    expect(dialog().getAttribute('aria-label')).toBe('¿Eliminar tu cuenta?');
    expect(texts('h2')).toEqual(['¿Eliminar tu cuenta?']);
    expect(texts('.note')).toEqual([
      'Se eliminarán todos tus eventos, con sus fechas, votos y emails.',
      'Quien abra el enlace para votar o el de resultados verá que la página no existe.',
    ]);
    expect(dialog().querySelector('.note strong')?.textContent).toBe('todos tus eventos');
    expect(texts('.final')).toEqual([
      'Para confirmarlo, te enviaremos un código a ana@example.com.',
    ]);
    expect(dialog().querySelector('.final strong')?.textContent).toBe('ana@example.com');
    expect(buttons()).toEqual(['Volver', 'Enviar código']);
    expect(button('Enviar código').classList).toContain('danger');
  });

  it('closes with "Volver", sending nothing', async () => {
    await render();

    button('Volver').click();
    await pass();

    expect(closings).toBe(1);
    httpTesting.expectNone(sendCode);
  });

  it('sends the code, saying so on its button, then asks for it', async () => {
    await render();

    button('Enviar código').click();
    await pass();
    expect(button('Enviando…').disabled).toBe(true);
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
    await pass();

    expect(texts('h2')).toEqual(['Escribe el código']);
    expect(texts('.lead')).toEqual(['Te hemos enviado un código de 6 cifras a ana@example.com.']);
    expect(texts('.hint')).toEqual(['Tu cuenta se eliminará al escribir la última cifra.']);
    expect(buttons()).toEqual(['Reenviar código en 30 s', 'Volver']);
    expect(document.activeElement).toBe(field());
    expect(closings).toBe(0);
  });

  it('sends nothing more while the code is on its way', async () => {
    await render();

    button('Enviar código').click();
    await pass();
    button('Enviando…').click();
    await pass();

    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 30 });
  });

  it('says so when the code could not be sent, and sends it again', async () => {
    await render();

    button('Enviar código').click();
    await pass();
    httpTesting
      .expectOne(sendCode)
      .flush(
        { error: { code: 'CODE_NOT_DELIVERED', message: 'Not delivered', details: [] } },
        { status: 502, statusText: 'Bad Gateway' },
      );
    await pass();

    expect(texts('.failed')).toEqual(['No se ha podido enviar el código. Inténtalo de nuevo.']);
    expect(button('Enviar código').disabled).toBe(false);
    await codeSent();
    expect(texts('h2')).toEqual(['Escribe el código']);
  });

  it('says when too many codes were asked, and leaves no room for it once the wait is over', async () => {
    await render();

    button('Enviar código').click();
    await pass();
    httpTesting
      .expectOne(sendCode)
      .flush(
        { error: { code: 'RATE_LIMITED', message: 'Too many', details: [] } },
        { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '2' } },
      );
    await pass();

    expect(texts('[role="alert"]')).toEqual([
      'Has pedido demasiados códigos. Podrás pedir otro en 2 s.',
    ]);
    expect(button('Enviar código').disabled).toBe(true);
    await pass(2000);
    expect(dialog().querySelector('.failed')).toBeNull();
    expect(button('Enviar código').disabled).toBe(false);
  });

  it('closes with "Volver" on the code too', async () => {
    await render();
    await codeSent();

    button('Volver').click();
    await pass();

    expect(closings).toBe(1);
  });

  it('deletes the account with the last digit, opens the home page and says what went with it', async () => {
    await render();
    TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');
    await codeSent();

    await type('482913');
    expect(texts('.checking')).toEqual(['Eliminando…']);
    expect(button('Volver').disabled).toBe(true);
    const request = httpTesting.expectOne(deletion);
    expect(request.request.body).toEqual({ code: '482913' });
    expect(TestBed.inject(Toaster).message()).toBeNull();
    request.flush({ deleted: true, events: 2 });
    await pass();

    expect(TestBed.inject(Session).account()).toBeNull();
    expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(TestBed.inject(Toaster).message()).toBe('Se han eliminado tu cuenta y tus eventos.');
  });

  it('says only the account went when it had no events', async () => {
    await render();
    await codeSent();

    await type('482913');
    httpTesting.expectOne(deletion).flush({ deleted: true, events: 0 });
    await pass();

    expect(TestBed.inject(Toaster).message()).toBe('Se ha eliminado tu cuenta.');
  });

  it('keeps the account, and says so, when the code is wrong', async () => {
    await render();
    await codeSent();

    await type('482914');
    httpTesting
      .expectOne(deletion)
      .flush(
        { error: { code: 'WRONG_CODE', message: 'Wrong', details: [], attemptsLeft: 4 } },
        { status: 400, statusText: 'Bad Request' },
      );
    await pass();

    expect(texts('.error')).toContain('Código incorrecto. Te quedan 4 intentos.');
    expect(button('Volver').disabled).toBe(false);
    expect(TestBed.inject(Session).account()).toEqual(ana);
    expect(TestBed.inject(Router).url).toBe('/my-events');
    expect(TestBed.inject(Toaster).message()).toBeNull();
  });

  it('stays open while the account is deleted, until the answer is known', async () => {
    await render();
    await codeSent();

    await type('482914');
    // Once the wait of a dialog just opened is over, a tap on the scrim, and Escape (the browser
    // asks first and closes unless told not to).
    await pass(400);
    dialog().click();
    const escape = new Event('cancel', { cancelable: true });
    dialog().dispatchEvent(escape);
    await pass();
    expect(escape.defaultPrevented).toBe(true);
    expect(dialog().hasAttribute('open')).toBe(true);
    httpTesting
      .expectOne(deletion)
      .flush(
        { error: { code: 'WRONG_CODE', message: 'Wrong', details: [], attemptsLeft: 4 } },
        { status: 400, statusText: 'Bad Request' },
      );
    await pass();

    expect(closings).toBe(0);
    dialog().click();
    await pass();
    expect(closings).toBe(1);
  });

  it('can be closed again, and the code tried again, when the deletion is not answered within 20 seconds', async () => {
    await render();
    await codeSent();

    await type('482913');
    const request = httpTesting.expectOne(deletion);
    await pass(19_999);
    expect(button('Volver').disabled).toBe(true);
    await pass(1);

    expect(request.cancelled).toBe(true);
    expect(texts('.error')).toContain('No se ha podido comprobar el código.');
    expect(button('Volver').disabled).toBe(false);
    expect(TestBed.inject(Session).account()).toEqual(ana);
    button('Reintentar').click();
    await pass();
    httpTesting.expectOne(deletion).flush({ deleted: true, events: 0 });
    await pass();
    expect(TestBed.inject(Router).url).toBe('/');
  });

  function signedOut(request: TestRequest): void {
    request.flush(
      { error: { code: 'UNAUTHENTICATED', message: 'No session', details: [] } },
      { status: 401, statusText: 'Unauthorized' },
    );
  }

  function expectSignedOutAtHome(): void {
    expect(TestBed.inject(Session).account()).toBeNull();
    expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(TestBed.inject(Toaster).message()).toBe(
      'Se ha cerrado tu sesión. Si al volver a entrar no ves tus eventos, tu cuenta ya se eliminó.',
    );
  }

  it('signs out at home, saying how to check, when the deletion was answered without a session (its first answer lost)', async () => {
    await render();
    TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');
    await codeSent();

    await type('482913');
    httpTesting.expectOne(deletion).error(new ProgressEvent('error'));
    await pass();
    expect(texts('.error')).toContain('No se ha podido comprobar el código.');
    expect(TestBed.inject(Toaster).message()).toBeNull();
    button('Reintentar').click();
    await pass();
    signedOut(httpTesting.expectOne(deletion));
    await pass();

    expectSignedOutAtHome();
  });

  it('signs out at home, saying how to check, when the first code was answered without a session', async () => {
    await render();
    TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');

    button('Enviar código').click();
    await pass();
    signedOut(httpTesting.expectOne(sendCode));
    await pass();

    expectSignedOutAtHome();
    expect(texts('.failed').join('')).toBe('');
  });

  it('signs out at home, saying how to check, when a new code was answered without a session', async () => {
    await render();
    TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');
    await codeSent(30);

    await pass(30_000);
    button('Reenviar código').click();
    await pass();
    signedOut(httpTesting.expectOne(sendCode));
    await pass();

    expectSignedOutAtHome();
  });

  it('sends a new deletion code with "Reenviar código" once the wait is over', async () => {
    await render();
    await codeSent(30);

    await pass(30_000);
    button('Reenviar código').click();
    await pass();
    httpTesting.expectOne(sendCode).flush({ sent: true, resendAfterSeconds: 45 });
    await pass();

    expect(buttons()).toContain('Reenviar código en 45 s');
  });
});

describe('AccountDeletion as it closes', () => {
  let fixture: ComponentFixture<Menu>;
  let fadeEnds: () => void;

  beforeEach(async () => {
    vi.useFakeTimers();
    const fade = {
      finished: new Promise<Animation>((resolve) => {
        fadeEnds = () => {
          resolve(fade);
        };
      }),
    } as Animation;
    vi.spyOn(HTMLDialogElement.prototype, 'getAnimations').mockReturnValue([fade]);
    TestBed.configureTestingModule({
      imports: [Menu],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
      ],
      // What leaves is held on the page by Angular's leave animations, off in tests by default.
      animationsEnabled: true,
    });
    fixture = TestBed.createComponent(Menu);
    await pass();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function pass(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
  }

  function deletion(): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('app-account-deletion');
  }

  it('stays on the page, closed, until its dialog has faded out', async () => {
    const closing = deletion()!;
    const back = [...closing.querySelectorAll('button')].find(
      (each) => each.textContent.trim() === 'Volver',
    )!;
    back.click();
    await pass();

    expect(fixture.componentInstance.shown()).toBe(false);
    expect(deletion()).toBe(closing);
    expect(closing.querySelector('dialog')?.open).toBe(false);

    fadeEnds();
    await pass();

    expect(deletion()).toBeNull();
  });
});
