import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import {
  type ComponentFixture,
  DeferBlockBehavior,
  DeferBlockState,
  TestBed,
} from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { literalValues } from '../../../styles/token-usage';
import { Toaster } from '../../shared/ui/toast';
import { ManagementTokens } from '../auth/management-tokens';
import { Session } from '../auth/session';
import { provideI18n } from '../i18n/provide-i18n';
import { AccountMenu } from './account-menu';
import { TIP_LINGER_MS } from '../../shared/ui/hover-tip';
import menuStyles from './account-menu.scss' with { loader: 'text' };

@Component({ template: '' })
class Blank {}

const ana = { name: 'Ana', email: 'ana@example.com' };
const signOutRequest = { method: 'POST', url: '/api/auth/sign-out' };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('AccountMenu', () => {
  let fixture: ComponentFixture<AccountMenu> | undefined;
  let httpTesting: HttpTestingController;
  let outside: HTMLButtonElement;

  function configure(deferBlockBehavior: DeferBlockBehavior): void {
    TestBed.configureTestingModule({
      deferBlockBehavior,
      imports: [AccountMenu],
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => {
    configure(DeferBlockBehavior.Playthrough);
    outside = document.createElement('button');
    document.body.append(outside);
  });

  afterEach(() => {
    httpTesting.verify();
    (fixture?.nativeElement as HTMLElement | undefined)?.remove();
    fixture = undefined;
    outside.remove();
    localStorage.clear();
  });

  async function render(account = ana): Promise<void> {
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(account);
    await TestBed.inject(Router).navigateByUrl('/my-events');
    fixture = TestBed.createComponent(AccountMenu);
    fixture.componentRef.setInput('account', account);
    document.body.append(element());
    await stable();
  }

  function element(): HTMLElement {
    return fixture!.nativeElement as HTMLElement;
  }

  function stable(): Promise<unknown> {
    return fixture!.whenStable();
  }

  function toggle(): HTMLButtonElement {
    return element().querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  }

  function menu(): HTMLElement | null {
    return element().querySelector<HTMLElement>('.menu');
  }

  function item(name: string): HTMLElement {
    return Array.from(menu()!.querySelectorAll<HTMLElement>('a, button')).find(
      (candidate) => candidate.textContent.trim() === name,
    )!;
  }

  async function open(): Promise<void> {
    toggle().click();
    await stable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(menuStyles)).toEqual([]);
  });

  it('shows the initial of the account’s name on a button named after it, the menu closed', async () => {
    await render();

    expect(toggle().textContent.trim()).toBe('A');
    expect(toggle().getAttribute('aria-label')).toBe('Cuenta de Ana');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(menu()).toBeNull();
  });

  it.each([
    ['in capitals, whatever the name’s', { name: 'ángel', email: 'angel@example.com' }, 'Á'],
    ['past the spaces before the name', { name: '  bea', email: 'x@example.com' }, 'B'],
    ['whole, when it is more than one code unit', { name: '😀 Ana', email: 'x@example.com' }, '😀'],
  ])('shows the initial %s', async (_name, account, initial) => {
    await render(account);

    expect(toggle().textContent.trim()).toBe(initial);
  });

  it.each([
    ['', 'Z'],
    ['   ', 'Z'],
  ])('shows the email’s first letter for an account without a name (%j)', async (name, initial) => {
    await render({ name, email: 'zoe@example.com' });

    expect(toggle().textContent.trim()).toBe(initial);
    expect(toggle().getAttribute('aria-label')).toBe('Cuenta de zoe@example.com');
  });

  it('opens under its button with the email, "Mis eventos", "Apps conectadas", "Privacidad y condiciones" and "Cerrar sesión"', async () => {
    await render();

    await open();

    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-controls')).toBe(menu()!.id);
    expect(menu()!.querySelector('.email')?.textContent.trim()).toBe('ana@example.com');
    expect(
      Array.from(
        menu()!.querySelectorAll('a, button'),
        (each) => each.getAttribute('aria-label') ?? each.textContent.trim(),
      ),
    ).toEqual([
      'Cambiar mi nombre',
      'Eliminar mi cuenta',
      'Mis eventos',
      'Apps conectadas',
      'Privacidad y condiciones',
      'Cerrar sesión',
    ]);
    expect(item('Mis eventos').getAttribute('href')).toBe('/my-events');
    expect(item('Apps conectadas').getAttribute('href')).toBe('/connected-apps');
    expect(item('Privacidad y condiciones').getAttribute('href')).toBe('/privacy');
    expect(item('Privacidad y condiciones').getAttribute('target')).toBeNull();
    expect(item('Cerrar sesión').getAttribute('type')).toBe('button');
  });

  it('closes when its button is pressed again', async () => {
    await render();
    await open();

    await open();

    expect(menu()).toBeNull();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes with Escape, the focus back on its button', async () => {
    await render();
    await open();
    item('Cerrar sesión').focus();

    item('Cerrar sesión').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await stable();

    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });

  it('holds the focus on its button once pressed, which Safari leaves on the page, so Escape reaches it', async () => {
    await render();
    (document.activeElement as HTMLElement | null)?.blur();

    // Like Safari, the test's browser gives a pressed button no focus.
    await open();

    expect(document.activeElement).toBe(toggle());
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await stable();
    expect(menu()).toBeNull();
  });

  it('leaves the focus where it is when Escape is pressed with the menu closed', async () => {
    await render();
    outside.focus();

    toggle().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await stable();

    expect(document.activeElement).toBe(outside);
  });

  it('closes with a press outside it, and stays open with one on its email', async () => {
    await render();
    await open();

    menu()!.querySelector<HTMLElement>('.email')!.click();
    await stable();
    expect(menu()).not.toBeNull();

    outside.click();
    await stable();
    expect(menu()).toBeNull();
  });

  it('can hold the focus itself, out of the Tab order, for a press on none of its controls', async () => {
    await render();
    await open();

    expect(menu()!.getAttribute('tabindex')).toBe('-1');
  });

  it('closes when the focus moves out of it, and stays open while it moves inside', async () => {
    await render();
    await open();

    item('Mis eventos').focus();
    await stable();
    expect(menu()).not.toBeNull();

    outside.focus();
    await stable();
    expect(menu()).toBeNull();
  });

  it.each(['Mis eventos', 'Apps conectadas', 'Privacidad y condiciones'])(
    'closes once "%s" is chosen',
    async (name) => {
      await render();
      await open();

      item(name).click();
      await stable();

      expect(menu()).toBeNull();
    },
  );

  describe('the name over the email', () => {
    function name(): HTMLElement | null {
      return menu()!.querySelector<HTMLElement>('.name');
    }

    function pencil(): HTMLButtonElement | null {
      return menu()!.querySelector<HTMLButtonElement>('.pencil');
    }

    function field(): HTMLInputElement | null {
      return menu()!.querySelector<HTMLInputElement>('app-account-name-field input');
    }

    async function edit(): Promise<void> {
      pencil()!.click();
      await stable();
    }

    async function save(typed: string): Promise<void> {
      field()!.value = typed;
      field()!.dispatchEvent(new Event('input', { bubbles: true }));
      menu()!.querySelector<HTMLButtonElement>('app-account-name-field button')!.click();
      await settle();
      fixture!.detectChanges();
    }

    it('is the account’s, first in the menu, with a pencil that says what it does', async () => {
      await render();
      await open();

      const row = menu()!.firstElementChild!;
      expect(row.nextElementSibling?.className).toBe('email-row');
      expect(row.firstElementChild).toBe(name());
      expect(name()?.textContent.trim()).toBe('Ana');
      expect(name()?.classList).not.toContain('none');
      expect(pencil()?.getAttribute('type')).toBe('button');
      expect(pencil()?.getAttribute('aria-label')).toBe('Cambiar mi nombre');
      expect(menu()!.querySelector(`#${pencil()!.getAttribute('aria-describedby')!}`)).toBe(name());
      expect(field()).toBeNull();
    });

    it.each(['', '  '])('says "Sin nombre" for an account without one (%j)', async (none) => {
      await render({ ...ana, name: none });
      await open();

      expect(name()?.textContent.trim()).toBe('Sin nombre');
      expect(name()?.classList).toContain('none');
      expect(pencil()?.getAttribute('aria-label')).toBe('Añadir mi nombre');
    });

    it('is typed in its place once the pencil is pressed, the email still under it', async () => {
      await render();
      await open();

      await edit();

      expect(field()?.value).toBe('Ana');
      expect(document.activeElement).toBe(field());
      expect(name()).toBeNull();
      expect(pencil()).toBeNull();
      expect(menu()!.querySelector('.email')?.textContent.trim()).toBe('ana@example.com');
    });

    it('starts empty for an account without one, with nothing of "Sin nombre"', async () => {
      await render({ ...ana, name: ' ' });
      await open();

      await edit();

      expect(field()?.value).toBe('');
    });

    it('is the new one once it is saved, the focus on the pencil', async () => {
      await render();
      await open();
      await edit();

      await save('Bea');
      httpTesting.expectOne({ method: 'PATCH', url: '/api/me' }).flush({ ...ana, name: 'Bea' });
      await settle();
      const changed = TestBed.inject(Session).account();
      fixture!.componentRef.setInput('account', changed);
      await stable();

      expect(field()).toBeNull();
      expect(name()?.textContent.trim()).toBe('Bea');
      expect(document.activeElement).toBe(pencil());
      expect(toggle().textContent.trim()).toBe('B');
    });

    it('leaves the focus where the person took it while the name was being saved', async () => {
      await render();
      await open();
      await edit();
      await save('Bea');

      item('Mis eventos').focus();
      httpTesting.expectOne('/api/me').flush({ ...ana, name: 'Bea' });
      await settle();
      await stable();

      expect(field()).toBeNull();
      expect(document.activeElement).toBe(item('Mis eventos'));
    });

    it('says so once the pencil is pressed when the field’s code could not be loaded, the name in its place', async () => {
      TestBed.resetTestingModule();
      configure(DeferBlockBehavior.Manual);
      await render();
      await open();
      const [block] = await fixture!.getDeferBlocks();
      pencil()!.focus();
      await block!.render(DeferBlockState.Error);
      expect(menu()!.querySelector('[role="alert"]')).toBeNull();

      await edit();

      expect(name()?.textContent.trim()).toBe('Ana');
      expect(document.activeElement).toBe(pencil());
      expect(menu()!.querySelector('[role="alert"]')?.textContent.trim()).toBe(
        'No se ha podido cargar. Recarga la página e inténtalo de nuevo.',
      );
    });

    it('is left as it was with Escape, the menu still open; another one closes it', async () => {
      await render();
      await open();
      await edit();

      field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await stable();
      expect(field()).toBeNull();
      expect(name()?.textContent.trim()).toBe('Ana');
      expect(document.activeElement).toBe(pencil());

      pencil()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await stable();
      expect(menu()).toBeNull();
    });

    it('shows the name, not its field, when the menu closed while it was typed and opens again', async () => {
      await render();
      await open();
      await edit();
      outside.click();
      await stable();
      expect(menu()).toBeNull();

      await open();

      expect(field()).toBeNull();
      expect(name()?.textContent.trim()).toBe('Ana');
    });
  });

  describe('the trash beside the email', () => {
    beforeEach(() => {
      // jsdom has no modal dialogs: these stand for the browser's, closing with a `close` event.
      HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      };
      HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      };
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    });

    function trash(): HTMLButtonElement {
      return menu()!.querySelector<HTMLButtonElement>('.email-row button')!;
    }

    function deletion(): HTMLDialogElement | null {
      return element().querySelector('dialog');
    }

    function tooltip(): HTMLElement | null {
      return element().querySelector<HTMLElement>('app-tooltip');
    }

    function pointer(type: 'pointerenter' | 'pointerout', pointerType: string): void {
      const event = new PointerEvent(type, {
        bubbles: type === 'pointerout',
        pointerType,
      });
      trash().dispatchEvent(event);
    }

    it('is a button named "Eliminar mi cuenta" at the end of the email’s row', async () => {
      await render();
      await open();

      const row = menu()!.querySelector('.email-row')!;
      expect(row.firstElementChild?.textContent.trim()).toBe('ana@example.com');
      expect(row.lastElementChild).toBe(trash());
      expect(trash().getAttribute('type')).toBe('button');
      expect(trash().getAttribute('aria-label')).toBe('Eliminar mi cuenta');
    });

    it('says "Eliminar mi cuenta" before it, on the email’s row, while the mouse is over it', async () => {
      await render();
      await open();

      pointer('pointerenter', 'mouse');
      await stable();
      expect(tooltip()?.textContent.trim()).toBe('Eliminar mi cuenta');
      expect(tooltip()?.classList).toContain('start');
      expect(tooltip()?.parentElement?.classList).toContain('email-row');

      pointer('pointerout', 'mouse');
      await new Promise((resolve) => setTimeout(resolve, TIP_LINGER_MS));
      await stable();
      expect(tooltip()).toBeNull();
    });

    it('keeps "Eliminar mi cuenta" while the mouse moves onto it to read it, until Escape', async () => {
      await render();
      await open();
      pointer('pointerenter', 'mouse');
      await stable();

      trash().dispatchEvent(
        new MouseEvent('pointerout', { bubbles: true, relatedTarget: tooltip() }),
      );
      await stable();
      expect(tooltip()?.textContent.trim()).toBe('Eliminar mi cuenta');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await stable();
      expect(tooltip()).toBeNull();
    });

    it('says nothing when a finger touches it', async () => {
      await render();
      await open();

      pointer('pointerenter', 'touch');
      await stable();

      expect(tooltip()).toBeNull();
    });

    it('closes the menu and asks whether to delete the account, the focus back on the menu’s button', async () => {
      await render();
      await open();

      trash().click();
      await stable();

      expect(menu()).toBeNull();
      expect(tooltip()).toBeNull();
      expect(deletion()?.getAttribute('aria-label')).toBe('¿Eliminar tu cuenta?');
      expect(deletion()?.textContent).toContain('ana@example.com');
      expect(document.activeElement).toBe(toggle());
    });

    it('takes the question away once it is closed', async () => {
      await render();
      await open();
      trash().click();
      await stable();

      deletion()!.close();
      await stable();

      expect(deletion()).toBeNull();
    });
  });

  describe('"Cerrar sesión"', () => {
    it('signs out, opens the home page and says "Has cerrado sesión."', async () => {
      await render();
      TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');
      await open();

      item('Cerrar sesión').click();
      await stable();
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(toggle());
      expect(TestBed.inject(Toaster).message()).toBeNull();
      httpTesting.expectOne(signOutRequest).flush({ signedOut: true });
      await settle();

      expect(TestBed.inject(Session).account()).toBeNull();
      expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/');
      expect(TestBed.inject(Toaster).message()).toBe('Has cerrado sesión.');
    });

    it('says so and stays on the page, still signed in, when the server could not sign out', async () => {
      await render();
      await open();

      item('Cerrar sesión').click();
      httpTesting
        .expectOne(signOutRequest)
        .flush(
          { error: { code: 'INTERNAL_ERROR', message: 'Unexpected', details: [] } },
          { status: 500, statusText: 'Server Error' },
        );
      await settle();

      expect(TestBed.inject(Toaster).message()).toBe(
        'No se ha podido cerrar sesión. Inténtalo de nuevo.',
      );
      expect(TestBed.inject(Router).url).toBe('/my-events');
      expect(TestBed.inject(Session).account()).toEqual(ana);
    });
  });
});
