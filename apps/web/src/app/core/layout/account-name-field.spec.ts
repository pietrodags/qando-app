import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { literalValues } from '../../../styles/token-usage';
import { Toaster } from '../../shared/ui/toast';
import { Session } from '../auth/session';
import { provideI18n } from '../i18n/provide-i18n';
import { AccountNameField } from './account-name-field';
import fieldStyles from './account-name-field.scss' with { loader: 'text' };

const ana = { name: 'Ana', email: 'ana@example.com' };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('AccountNameField', () => {
  let fixture: ComponentFixture<AccountNameField>;
  let httpTesting: HttpTestingController;
  let closed: number;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AccountNameField],
      providers: [provideI18n(), provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    closed = 0;
  });

  afterEach(() => {
    httpTesting.verify();
    (fixture.nativeElement as HTMLElement).remove();
  });

  async function render(name = ana.name): Promise<void> {
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush({ ...ana, name });
    fixture = TestBed.createComponent(AccountNameField);
    fixture.componentRef.setInput('name', name);
    fixture.componentInstance.closed.subscribe(() => closed++);
    document.body.append(element());
    await fixture.whenStable();
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function field(): HTMLInputElement {
    return element().querySelector('input')!;
  }

  function save(): HTMLButtonElement {
    return element().querySelector('button')!;
  }

  function said(): string | undefined {
    return element().querySelector('[role="alert"]')?.textContent.trim();
  }

  async function type(name: string): Promise<void> {
    field().value = name;
    field().dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
  }

  async function press(): Promise<void> {
    save().click();
    await fixture.whenStable();
  }

  /** Whether the event went on past the field. */
  async function pressEscape(): Promise<boolean> {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    let heard = false;
    const hear = (): void => {
      heard = true;
    };
    document.body.addEventListener('keydown', hear);
    field().dispatchEvent(event);
    document.body.removeEventListener('keydown', hear);
    await fixture.whenStable();
    return heard;
  }

  function sent(): TestRequest {
    return httpTesting.expectOne({ method: 'PATCH', url: '/api/me' });
  }

  async function saveUnanswered(name: string): Promise<TestRequest> {
    await type(name);
    save().click();
    await settle();
    fixture.detectChanges();
    return sent();
  }

  async function notSaved(request: TestRequest): Promise<void> {
    request.error(new ProgressEvent('error'));
    await settle();
    httpTesting.expectOne('/api/auth/session').flush(ana);
    await settle();
  }

  async function answered(): Promise<void> {
    await settle();
    await fixture.whenStable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(fieldStyles)).toEqual([]);
    fixture = TestBed.createComponent(AccountNameField);
    httpTesting.match('/api/auth/session');
  });

  it('starts with the account’s name, the cursor at its end, beside "Guardar"', async () => {
    await render();

    expect(field().value).toBe('Ana');
    expect(field().getAttribute('aria-label')).toBe('Tu nombre');
    expect(field().autocomplete).toBe('name');
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([3, 3]);
    expect(save().getAttribute('aria-label')).toBe('Guardar');
    expect(said()).toBeUndefined();
  });

  it('starts empty for an account without a name', async () => {
    await render('');

    expect(field().value).toBe('');
  });

  it('saves the name without the spaces around it, and closes once it is saved', async () => {
    await render();

    const request = await saveUnanswered('  Ana María ');
    expect(request.request.body).toEqual({ name: 'Ana María' });
    expect(closed).toBe(0);
    request.flush({ ...ana, name: 'Ana María' });
    await answered();

    expect(closed).toBe(1);
    expect(TestBed.inject(Session).account()?.name).toBe('Ana María');
  });

  it.each(['Ana', ' Ana '])(
    'closes sending nothing when the name is the same (%j)',
    async (name) => {
      await render();

      await type(name);
      await press();

      expect(closed).toBe(1);
    },
  );

  it.each([
    ['', 'Escribe tu nombre.'],
    ['   ', 'Escribe tu nombre.'],
    ['A', 'Tu nombre necesita al menos 2 letras.'],
  ])('says what a name lacks and sends nothing (%j)', async (name, sentence) => {
    await render();
    await type(name);
    expect(said()).toBeUndefined();
    expect(field().getAttribute('aria-invalid')).toBeNull();
    expect(field().getAttribute('aria-describedby')).toBeNull();

    save().focus();
    await press();

    expect(said()).toBe(sentence);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    const described = field().getAttribute('aria-describedby')!;
    expect(element().querySelector(`#${described}`)?.textContent.trim()).toBe(sentence);
    expect(document.activeElement).toBe(field());
    expect(closed).toBe(0);
  });

  it('says nothing more of a name refused once another is typed', async () => {
    await render();
    await type('A');
    await press();

    await type('An');

    expect(said()).toBeUndefined();
    expect(field().getAttribute('aria-invalid')).toBeNull();
    expect(field().getAttribute('aria-describedby')).toBeNull();
    // Nor when it lacks something again, until it is to be saved.
    await type('A');
    expect(said()).toBeUndefined();
  });

  it('stops the name at 30 characters', async () => {
    await render();

    await type('a'.repeat(31));

    expect(field().value).toBe('a'.repeat(30));
  });

  it('says a name not saved, keeping what was typed, and saves it when pressed again', async () => {
    await render();

    await notSaved(await saveUnanswered('Ana María'));
    await answered();

    expect(said()).toBe('No se ha podido guardar tu nombre. Inténtalo de nuevo.');
    expect(field().value).toBe('Ana María');
    // Nothing is wrong with the name itself.
    expect(field().getAttribute('aria-invalid')).toBeNull();
    expect(closed).toBe(0);

    save().click();
    await settle();
    fixture.detectChanges();
    expect(said()).toBeUndefined();
    sent().flush({ ...ana, name: 'Ana María' });
    await answered();
    expect(closed).toBe(1);
  });

  it('sends the name shown too after one not saved: that one may have been saved', async () => {
    await render();
    await notSaved(await saveUnanswered('Ana María'));

    const request = await saveUnanswered('Ana');

    expect(request.request.body).toEqual({ name: 'Ana' });
    request.flush(ana);
    await answered();
    expect(closed).toBe(1);
  });

  it('says nothing more of a name not saved once another is typed', async () => {
    await render();
    await notSaved(await saveUnanswered('Ana María'));
    await answered();

    await type('Ana M.');

    expect(said()).toBeUndefined();
  });

  it('waits for the answer: nothing can be typed, and another press sends nothing more', async () => {
    await render();
    expect(field().readOnly).toBe(false);
    expect(element().querySelector('.spinner')).toBeNull();

    const request = await saveUnanswered('Ana María');

    expect(field().readOnly).toBe(true);
    expect(save().disabled).toBe(false);
    expect(element().querySelector('.spinner')).not.toBeNull();
    save().click();
    await settle();
    httpTesting.expectNone('/api/me');
    request.flush({ ...ana, name: 'Ana María' });
    await answered();
    expect(closed).toBe(1);
  });

  it('keeps what is typed when the account’s name changes elsewhere meanwhile', async () => {
    await render();
    await type('Ana M.');

    fixture.componentRef.setInput('name', 'Anita');
    await fixture.whenStable();

    expect(field().value).toBe('Ana M.');
  });

  it('is left with Escape, which goes no further, the name as it was', async () => {
    await render();
    await type('Ana María');

    const heard = await pressEscape();

    expect(closed).toBe(1);
    expect(heard).toBe(false);
  });

  it('lets Escape through while the name is being saved, for the menu to close', async () => {
    await render();
    const request = await saveUnanswered('Ana María');

    const heard = await pressEscape();

    expect(closed).toBe(0);
    expect(heard).toBe(true);
    request.flush({ ...ana, name: 'Ana María' });
    await answered();
  });

  it('says it on the page when the name was not saved once the menu is closed', async () => {
    await render();
    const request = await saveUnanswered('Ana María');
    fixture.destroy();

    await notSaved(request);

    expect(TestBed.inject(Toaster).message()).toBe(
      'No se ha podido guardar tu nombre. Inténtalo de nuevo.',
    );
  });

  it('says nothing when the name was saved once the menu is closed', async () => {
    await render();
    const request = await saveUnanswered('Ana María');
    fixture.destroy();

    request.flush({ ...ana, name: 'Ana María' });
    await settle();

    expect(TestBed.inject(Toaster).message()).toBeNull();
    expect(closed).toBe(0);
  });

  it('says that the session had ended, when the server knew none any more', async () => {
    await render();

    (await saveUnanswered('Ana María')).flush(
      { error: { code: 'UNAUTHENTICATED', message: 'No session', details: [] } },
      { status: 401, statusText: 'Unauthorized' },
    );
    await answered();

    expect(TestBed.inject(Toaster).message()).toBe(
      'Tu sesión ha caducado. Entra de nuevo para cambiar tu nombre.',
    );
    expect(TestBed.inject(Session).account()).toBeNull();
    expect(closed).toBe(0);
    expect(said()).toBeUndefined();
  });
});
