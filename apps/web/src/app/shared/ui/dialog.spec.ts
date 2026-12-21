import { ApplicationRef, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { Dialog, type DialogTone } from './dialog';
import dialogStyles from './dialog.scss' with { loader: 'text' };

@Component({
  imports: [Dialog],
  template: `
    @if (shown()) {
      <app-dialog
        label="martes, 8 de diciembre"
        (closed)="closings = closings + 1; shown.set(false)"
      >
        <button type="button" class="inside">8:00</button>
      </app-dialog>
    }
  `,
})
class Host {
  readonly shown = signal(true);
  closings = 0;
}

@Component({
  imports: [Dialog],
  template: `
    @if (shown()) {
      <app-dialog
        label="¿Confirmar el viernes 10 de julio?"
        confirmLabel="Confirmar"
        [tone]="tone()"
        (confirmed)="events.push('confirmed')"
        (closed)="events.push('closed'); shown.set(false)"
      >
        <p class="inside">La votación se cerrará.</p>
      </app-dialog>
    }
  `,
})
class QuestionHost {
  readonly shown = signal(true);
  readonly tone = signal<DialogTone>('action');
  readonly events: string[] = [];
}

/** The dialog's own `WAIT_MS`, which it does not export. */
const WAIT = 400;

async function pass(fixture: ComponentFixture<unknown>, ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  TestBed.inject(ApplicationRef).tick();
  fixture.detectChanges();
}

describe('Dialog', () => {
  let fixture: ComponentFixture<Host>;
  let modals: number;

  // jsdom has no modal dialogs: these stand for the browser's, closing with a `close` event.
  beforeEach(async () => {
    vi.useFakeTimers();
    modals = 0;
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      modals += 1;
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({ imports: [Host], providers: [provideI18n()] });
    fixture = TestBed.createComponent(Host);
    await pass(fixture);
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  function dialog(): HTMLDialogElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('dialog');
  }

  function done(): HTMLButtonElement {
    return dialog()!.querySelector<HTMLButtonElement>('button.done')!;
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(dialogStyles)).toEqual([]);
  });

  it('opens as a modal while it is in the page, named, with what it is given', () => {
    expect(modals).toBe(1);
    expect(dialog()?.hasAttribute('open')).toBe(true);
    expect(dialog()?.getAttribute('aria-label')).toBe('martes, 8 de diciembre');
    expect(dialog()?.querySelector('.inside')?.textContent).toBe('8:00');
  });

  it('closes with the round ✓ at the bottom, its only button', async () => {
    expect(done().getAttribute('aria-label')).toBe('Listo');
    expect(dialog()?.querySelectorAll('button:not(.inside)')).toHaveLength(1);

    done().click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
    expect(dialog()).toBeNull();
  });

  it('is marked waiting as it opens, and no longer once 0.4 s have passed', async () => {
    expect(dialog()?.hasAttribute('data-waiting')).toBe(true);

    await pass(fixture, WAIT - 1);
    expect(dialog()?.hasAttribute('data-waiting')).toBe(true);
    await pass(fixture, 1);
    expect(dialog()?.hasAttribute('data-waiting')).toBe(false);
  });

  it('stays open with a tap on the scrim while it waits; once the wait is over the tap closes it', async () => {
    dialog()!.click();
    await pass(fixture);
    expect(fixture.componentInstance.closings).toBe(0);
    expect(dialog()?.hasAttribute('open')).toBe(true);

    await pass(fixture, WAIT);
    dialog()!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
  });

  it('stays open with a tap inside the card, the wait over', async () => {
    await pass(fixture, WAIT);
    dialog()!.querySelector<HTMLElement>('.inside')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(0);
    expect(dialog()?.hasAttribute('open')).toBe(true);
  });

  it('closes when the browser closes it: Escape, or back on a phone', async () => {
    dialog()!.close();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
    expect(dialog()).toBeNull();
  });

  it('says it closed only once, and nothing when the page removes it', async () => {
    done().click();
    await pass(fixture);
    expect(fixture.componentInstance.closings).toBe(1);

    fixture.componentInstance.shown.set(true);
    await pass(fixture);
    fixture.componentInstance.shown.set(false);
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
  });
});

describe('Dialog asking a question', () => {
  let fixture: ComponentFixture<QuestionHost>;

  beforeEach(async () => {
    vi.useFakeTimers();
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({ imports: [QuestionHost], providers: [provideI18n()] });
    fixture = TestBed.createComponent(QuestionHost);
    await pass(fixture);
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  function dialog(): HTMLDialogElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('dialog');
  }

  function button(name: string): HTMLButtonElement | undefined {
    return [...(dialog()?.querySelectorAll('button') ?? [])].find(
      (candidate) => candidate.textContent.trim() === name,
    );
  }

  it('offers going back and the action, instead of the ✓', () => {
    expect(dialog()?.querySelector('button.done')).toBeNull();
    expect(
      [...dialog()!.querySelectorAll('button')].map((candidate) => candidate.textContent.trim()),
    ).toEqual(['Volver', 'Confirmar']);
    expect(dialog()?.querySelector('.inside')?.textContent).toBe('La votación se cerrará.');
  });

  it('colours the action by its tone: green by default, red or plain when asked', async () => {
    const tones = () => ['danger', 'plain'].filter((tone) => classes().contains(tone));
    const classes = () => button('Confirmar')!.classList;
    expect(tones()).toEqual([]);

    fixture.componentInstance.tone.set('danger');
    await pass(fixture);
    expect(tones()).toEqual(['danger']);

    fixture.componentInstance.tone.set('plain');
    await pass(fixture);
    expect(tones()).toEqual(['plain']);
  });

  it('says the action was chosen, then closes', async () => {
    button('Confirmar')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.events).toEqual(['confirmed', 'closed']);
    expect(dialog()).toBeNull();
  });

  it('closes without the action when going back', async () => {
    button('Volver')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.events).toEqual(['closed']);
  });

  it('closes without the action with a tap on the scrim once the wait is over', async () => {
    await pass(fixture, WAIT);
    dialog()!.click();
    await pass(fixture);

    expect(fixture.componentInstance.events).toEqual(['closed']);
  });
});

@Component({
  imports: [Dialog],
  template: `
    @if (shown()) {
      <app-dialog
        #dialog
        label="¿Eliminar tu cuenta?"
        [ownAnswers]="true"
        [held]="held()"
        (closed)="closings = closings + 1; shown.set(false)"
      >
        <button type="button" class="back" (click)="dialog.close()">Volver</button>
        <button type="button" class="send">Enviar código</button>
      </app-dialog>
    }
  `,
})
class OwnAnswersHost {
  readonly shown = signal(true);
  readonly held = signal(false);
  closings = 0;
}

describe('Dialog whose content brings its own answers', () => {
  let fixture: ComponentFixture<OwnAnswersHost>;

  beforeEach(async () => {
    vi.useFakeTimers();
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    TestBed.configureTestingModule({ imports: [OwnAnswersHost], providers: [provideI18n()] });
    fixture = TestBed.createComponent(OwnAnswersHost);
    await pass(fixture);
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  function dialog(): HTMLDialogElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('dialog');
  }

  it('adds no ✓ and no answers: only what it is given', () => {
    expect(dialog()?.hasAttribute('open')).toBe(true);
    expect(
      [...dialog()!.querySelectorAll('button')].map((candidate) => candidate.textContent.trim()),
    ).toEqual(['Volver', 'Enviar código']);
  });

  it('closes when its content closes it, saying so once', async () => {
    dialog()!.querySelector<HTMLButtonElement>('.back')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
    expect(dialog()).toBeNull();
  });

  it('stays open while its content is used', async () => {
    dialog()!.querySelector<HTMLButtonElement>('.send')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(0);
    expect(dialog()?.hasAttribute('open')).toBe(true);
  });

  it('still closes with a tap on the scrim once the wait is over', async () => {
    await pass(fixture, WAIT);
    dialog()!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
  });

  function escape(): boolean {
    const asked = new Event('cancel', { cancelable: true });
    dialog()!.dispatchEvent(asked);
    if (!asked.defaultPrevented) dialog()!.close();
    return asked.defaultPrevented;
  }

  it('lets Escape close it', async () => {
    expect(escape()).toBe(false);
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
  });

  it('stays open while held: neither the scrim, Escape nor its content close it', async () => {
    fixture.componentInstance.held.set(true);
    await pass(fixture, WAIT);

    dialog()!.click();
    expect(escape()).toBe(true);
    dialog()!.querySelector<HTMLButtonElement>('.back')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(0);
    expect(dialog()?.hasAttribute('open')).toBe(true);
  });

  function escapeStopped(): boolean {
    const press = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    dialog()!.dispatchEvent(press);
    return press.defaultPrevented;
  }

  it('is kept open against the browser only while it is held', async () => {
    expect(escapeStopped()).toBe(false);

    fixture.componentInstance.held.set(true);
    await pass(fixture);
    expect(escapeStopped()).toBe(true);

    fixture.componentInstance.held.set(false);
    await pass(fixture);
    expect(escapeStopped()).toBe(false);
  });

  it('taken away held, keeps nothing from the page', async () => {
    fixture.componentInstance.held.set(true);
    await pass(fixture);
    fixture.componentInstance.shown.set(false);
    await pass(fixture);

    const press = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(press);

    expect(dialog()).toBeNull();
    expect(press.defaultPrevented).toBe(false);
  });

  it('closes again once it is no longer held', async () => {
    fixture.componentInstance.held.set(true);
    await pass(fixture);
    fixture.componentInstance.held.set(false);
    await pass(fixture, WAIT);

    dialog()!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
  });
});

@Component({
  imports: [Dialog],
  template: `
    <app-dialog
      label="¿Confirmar el viernes 10 de julio?"
      confirmLabel="Confirmar"
      [held]="true"
      (confirmed)="confirmations = confirmations + 1"
    >
      <p>La votación se cerrará.</p>
    </app-dialog>
    <app-dialog label="martes, 8 de diciembre" [held]="true"><p>8:00</p></app-dialog>
  `,
})
class HeldAnswersHost {
  confirmations = 0;
}

describe('Dialog held with answers of its own', () => {
  it('neither closes nor confirms when its ✓ or its answers are pressed', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    TestBed.configureTestingModule({ imports: [HeldAnswersHost], providers: [provideI18n()] });
    const fixture = TestBed.createComponent(HeldAnswersHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    for (const answer of root.querySelectorAll<HTMLButtonElement>('button')) answer.click();
    await fixture.whenStable();

    expect([...root.querySelectorAll('dialog')].map((each) => each.hasAttribute('open'))).toEqual([
      true,
      true,
    ]);
    expect(fixture.componentInstance.confirmations).toBe(0);
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
});

@Component({
  imports: [Dialog],
  selector: 'app-held-inside',
  template: `<app-dialog label="martes, 8 de diciembre"><p>8:00</p></app-dialog>`,
})
class Inside {}

@Component({
  imports: [Dialog, Inside],
  template: `
    @if (shown()) {
      <app-dialog
        label="martes, 8 de diciembre"
        (closed)="closings = closings + 1; shown.set(false)"
      >
        <button type="button" class="inside">8:00</button>
      </app-dialog>
    }
    @if (insideShown()) {
      <app-held-inside />
    }
  `,
})
class LeavingHost {
  readonly shown = signal(true);
  readonly insideShown = signal(false);
  closings = 0;
}

describe('Dialog as it closes', () => {
  let fixture: ComponentFixture<LeavingHost>;
  let fadeEnds: () => void;
  let popovers: HTMLElement[];
  let leavingAsItClosed: boolean[];

  beforeEach(async () => {
    vi.useFakeTimers();
    popovers = [];
    leavingAsItClosed = [];
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      leavingAsItClosed.push(this.classList.contains('leaving'));
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    vi.spyOn(HTMLElement.prototype, 'showPopover').mockImplementation(function (this: HTMLElement) {
      popovers.push(this);
    });
    const fade = {
      finished: new Promise<Animation>((resolve) => {
        fadeEnds = () => {
          resolve(fade);
        };
      }),
    } as Animation;
    vi.spyOn(HTMLDialogElement.prototype, 'getAnimations').mockReturnValue([fade]);
    TestBed.configureTestingModule({
      imports: [LeavingHost],
      providers: [provideI18n()],
      // What leaves is held on the page by Angular's leave animations, off in tests by default.
      animationsEnabled: true,
    });
    fixture = TestBed.createComponent(LeavingHost);
    await pass(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  function dialog(): HTMLDialogElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('dialog');
  }

  async function faded(): Promise<void> {
    fadeEnds();
    await pass(fixture);
  }

  it('is closed at once, and stays drawn over the page as a popover, out of reach, until its fade ends', async () => {
    const closing = dialog()!;
    closing.querySelector<HTMLButtonElement>('button.done')!.click();
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(1);
    expect(dialog()).toBe(closing);
    expect(closing.hasAttribute('open')).toBe(false);
    expect(leavingAsItClosed).toEqual([true]);
    expect(popovers).toEqual([closing]);
    expect(closing.popover).toBe('manual');
    expect(closing.inert).toBe(true);

    await faded();

    expect(dialog()).toBeNull();
  });

  it('fades its scrim out from where its opening has got to', async () => {
    const closing = dialog()!;
    const drawn = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
      element === closing && pseudo === '::backdrop'
        ? ({
            opacity: closing.open && !closing.classList.contains('leaving') ? '0.4' : '1',
          } as CSSStyleDeclaration)
        : drawn(element, pseudo),
    );

    closing.querySelector<HTMLButtonElement>('button.done')!.click();
    await pass(fixture);

    expect(closing.style.getPropertyValue('--scrim-from')).toBe('0.4');
  });

  it('closes the same way with Escape, or back on a phone', async () => {
    const closing = dialog()!;
    const asked = new Event('cancel', { cancelable: true });
    closing.dispatchEvent(asked);
    await pass(fixture);

    expect(asked.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.closings).toBe(1);
    expect(popovers).toEqual([closing]);
    expect(closing.classList.contains('leaving')).toBe(true);
  });

  it('is held until its fade ends, though what it holds ends an animation meanwhile', async () => {
    const closing = dialog()!;
    closing.querySelector<HTMLButtonElement>('button.done')!.click();
    await pass(fixture);

    closing.querySelector('.inside')!.dispatchEvent(new Event('animationend', { bubbles: true }));
    await pass(fixture);

    expect(dialog()).toBe(closing);
  });

  it('is held until its fade ends, though the page opens it again meanwhile', async () => {
    const closing = dialog()!;
    closing.querySelector<HTMLButtonElement>('button.done')!.click();
    await pass(fixture);

    fixture.componentInstance.shown.set(true);
    await pass(fixture);

    const dialogs = (): HTMLDialogElement[] => [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('dialog'),
    ];
    const [, opened] = dialogs();
    expect(dialogs()).toEqual([closing, opened]);

    await faded();

    expect(dialogs()).toEqual([opened]);
  });

  it('taken away open, closes and fades the same way, saying nothing', async () => {
    const closing = dialog()!;
    fixture.componentInstance.shown.set(false);
    await pass(fixture);

    expect(fixture.componentInstance.closings).toBe(0);
    expect(closing.hasAttribute('open')).toBe(false);
    expect(popovers).toEqual([closing]);
    expect(dialog()).toBe(closing);

    await faded();

    expect(dialog()).toBeNull();
  });

  it('taken off the page with what holds it, is gone at once', async () => {
    fixture.componentInstance.shown.set(false);
    await pass(fixture);
    await faded();
    fixture.componentInstance.insideShown.set(true);
    await pass(fixture);
    popovers = [];

    fixture.componentInstance.insideShown.set(false);
    await pass(fixture);

    expect(dialog()).toBeNull();
    expect(popovers).toEqual([]);
  });
});
