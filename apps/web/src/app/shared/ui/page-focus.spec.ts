import { EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { PageFocus, providePageFocus } from './page-focus';

describe('PageFocus', () => {
  let header: HTMLElement;
  let logo: HTMLAnchorElement;
  let menu: HTMLButtonElement;
  let card: HTMLElement;
  let field: HTMLInputElement;

  beforeEach(() => {
    header = document.createElement('header');
    logo = document.createElement('a');
    logo.href = '/';
    menu = document.createElement('button');
    header.append(logo, menu);
    card = document.createElement('section');
    card.tabIndex = -1;
    field = document.createElement('input');
    card.append(field);
    document.body.append(header, card);
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', children: [] }]), providePageFocus()],
    });
    TestBed.inject(EnvironmentInjector);
  });

  afterEach(() => {
    header.remove();
    card.remove();
  });

  async function navigate(): Promise<void> {
    await TestBed.inject(Router).navigateByUrl('/next');
  }

  function moveToField(): void {
    TestBed.inject(PageFocus).moveTo(field);
  }

  it('moves the focus while nothing has it', () => {
    moveToField();

    expect(document.activeElement).toBe(field);
  });

  it('does nothing without an element, as when what was to take the focus is not on the page', () => {
    menu.focus();
    TestBed.inject(PageFocus).asked();

    TestBed.inject(PageFocus).moveTo(null);
    TestBed.inject(PageFocus).moveTo(undefined);

    expect(document.activeElement).toBe(menu);
  });

  it('moves the focus while what holds the element has it', () => {
    card.focus();

    moveToField();

    expect(document.activeElement).toBe(field);
  });

  it('scrolls the page to the element unless told not to', () => {
    const focused = vi.spyOn(field, 'focus');

    moveToField();
    field.blur();
    TestBed.inject(PageFocus).moveTo(field, { preventScroll: true });

    expect(focused.mock.calls).toEqual([[undefined], [{ preventScroll: true }]]);
  });

  it('leaves the focus on anything else', () => {
    menu.focus();

    moveToField();

    expect(document.activeElement).toBe(menu);
  });

  it('moves the focus while it is still where it was as the navigation started', async () => {
    logo.focus();
    await navigate();

    moveToField();

    expect(document.activeElement).toBe(field);
  });

  it('moves the focus while it is still where it was as the person asked for what arrives', () => {
    logo.focus();
    TestBed.inject(PageFocus).asked();

    moveToField();

    expect(document.activeElement).toBe(field);
  });

  it('leaves the focus moved since the person asked, even back where it was', () => {
    logo.focus();
    TestBed.inject(PageFocus).asked();
    menu.focus();
    logo.focus();

    moveToField();

    expect(document.activeElement).toBe(logo);
  });

  it('still counts the focus where it was as it comes back there, as when the window is left and found again', async () => {
    logo.focus();
    await navigate();
    logo.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    moveToField();

    expect(document.activeElement).toBe(field);
  });

  it('leaves the focus moved since the navigation started, even back where it was', async () => {
    logo.focus();
    await navigate();
    menu.focus();
    logo.focus();

    moveToField();

    expect(document.activeElement).toBe(logo);
  });

  it('leaves the focus moved while the page is on its way, as on the account menu opened then', async () => {
    let reached = (): void => undefined;
    const reaching = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let release = (): void => undefined;
    const released = new Promise<boolean>((resolve) => {
      release = () => {
        resolve(true);
      };
    });
    const held = (): Promise<boolean> => {
      reached();
      return released;
    };
    TestBed.inject(Router).resetConfig([{ path: '**', children: [], canActivate: [held] }]);
    logo.focus();
    const navigated = navigate();
    await reaching;
    menu.focus();
    release();
    await navigated;

    moveToField();

    expect(document.activeElement).toBe(menu);
  });

  it('sees the focus move even inside an element that stops its focus event', async () => {
    header.addEventListener('focusin', (event) => {
      event.stopPropagation();
    });
    logo.focus();
    await navigate();
    menu.focus();
    logo.focus();

    moveToField();

    expect(document.activeElement).toBe(logo);
  });

  it('moves the focus from what is on its way out, which still holds it', () => {
    menu.focus();
    header.setAttribute('inert', '');

    moveToField();

    expect(document.activeElement).toBe(field);
  });

  it('stops listening to the focus when the app is destroyed', async () => {
    logo.focus();
    await navigate();
    const pageFocus = TestBed.inject(PageFocus);
    TestBed.resetTestingModule();
    menu.focus();
    logo.focus();

    pageFocus.moveTo(field);

    expect(document.activeElement).toBe(field);
  });
});
