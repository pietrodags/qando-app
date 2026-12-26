import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { NewEventButton } from './new-event-button';
import { type WizardDraft, WizardDrafts, newDraft } from './wizard-draft';
import buttonStyles from './new-event-button.scss' with { loader: 'text' };

@Component({ template: '' })
class Elsewhere {}

@Component({ imports: [NewEventButton], template: '<app-new-event-button />' })
class Host {}

function drafts(): WizardDrafts {
  return TestBed.inject(WizardDrafts);
}

function empty(): WizardDraft {
  return { ...newDraft(), id: expect.any(String) as string };
}

function opened(): WizardDraft {
  return {
    ...newDraft(),
    details: { organizerName: 'Ana', nameFor: 'ana@example.com', title: '  ' },
    month: '2099-08',
  };
}

function halfMade(title = 'Cena de verano'): WizardDraft {
  return {
    ...newDraft(),
    id: 'dR4fT0fC3n4D3v3r4n0_-1',
    step: 2,
    details: { organizerName: '', nameFor: '', title },
    dates: { singles: ['2099-07-06'], ranges: [], saved: [], times: {}, timed: false },
  };
}

describe('NewEventButton', () => {
  let fixture: ComponentFixture<Host>;

  // jsdom has no modal dialogs: these stand for the browser's, closing with a `close` event.
  beforeEach(async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    // A tab without a draft, whatever the tests run before left (mutation runs share the storage).
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideRouter([
          { path: 'new', component: Elsewhere },
          { path: 'my-events', component: Elsewhere },
        ]),
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/my-events');
  });

  afterEach(() => {
    sessionStorage.clear();
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  async function render(): Promise<void> {
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  }

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(node: Element | null | undefined): string {
    return node?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  }

  function plus(): HTMLElement {
    const found = element().querySelector<HTMLElement>('app-new-event-button > button');
    if (found === null) throw new Error('No "+" on the page');
    return found;
  }

  function dialog(): HTMLDialogElement | null {
    return element().querySelector('dialog');
  }

  function answer(name: string): HTMLButtonElement {
    const found = [...(dialog()?.querySelectorAll('button') ?? [])].find(
      (button) => text(button) === name,
    );
    if (found === undefined) throw new Error(`No "${name}" in the question`);
    return found;
  }

  async function press(control: HTMLElement): Promise<void> {
    control.click();
    await fixture.whenStable();
  }

  function url(): string {
    return TestBed.inject(Router).url;
  }

  it('takes every value of its styles from the design tokens', () => {
    expect(literalValues(buttonStyles)).toEqual([]);
  });

  describe('with nothing half made', () => {
    it('is a button, an icon alone named for screen readers, that opens no question', async () => {
      await render();
      expect(plus().tagName).toBe('BUTTON');
      expect(plus().getAttribute('type')).toBe('button');
      expect(plus().hasAttribute('aria-haspopup')).toBe(false);
      expect(plus().getAttribute('aria-label')).toBe('Crear un evento');
      expect(text(plus())).toBe('');
      expect(plus().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('opens the wizard at once, with no question', async () => {
      await render();
      await press(plus());
      expect(dialog()).toBeNull();
      expect(url()).toBe('/new');
      expect(drafts().opening()).toEqual(empty());
    });

    it("opens it empty, with no question, while nothing is written or chosen in the wizard, whatever its step, its month or the account's name", async () => {
      drafts().keep(opened());
      await render();
      expect(plus().hasAttribute('aria-haspopup')).toBe(false);
      await press(plus());
      expect(dialog()).toBeNull();
      expect(url()).toBe('/new');
      expect(drafts().opening()).toEqual(empty());
    });

    it('leaves the draft as it is until it is pressed', async () => {
      drafts().keep(opened());
      await render();
      expect(drafts().opening().details.organizerName).toBe('Ana');
    });
  });

  describe('with an event half made', () => {
    beforeEach(() => {
      drafts().keep(halfMade());
    });

    it('is a button that asks, the same icon alone named for screen readers', async () => {
      await render();
      expect(plus().tagName).toBe('BUTTON');
      expect(plus().getAttribute('type')).toBe('button');
      expect(plus().getAttribute('aria-haspopup')).toBe('dialog');
      expect(plus().getAttribute('aria-label')).toBe('Crear un evento');
      expect(text(plus())).toBe('');
      expect(plus().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(dialog()).toBeNull();
    });

    it('asks first whether to finish it or start another, staying on its page', async () => {
      await render();
      await press(plus());

      expect(dialog()?.hasAttribute('open')).toBe(true);
      expect(dialog()?.getAttribute('aria-label')).toBe('Tienes un evento a medias');
      expect(text(dialog()?.querySelector('h2'))).toBe('Tienes un evento a medias');
      expect(text(dialog()?.querySelector('p'))).toBe(
        '«Cena de verano» aún no está creado. Si empiezas otro, se borrará lo que llevas hecho.',
      );
      const answers = [...(dialog()?.querySelectorAll('.answers > button') ?? [])];
      expect(answers.map((button) => text(button))).toEqual(['Acabarlo', 'Empezar otro']);
      expect(answers.map((button) => button.className)).toEqual(['answer', 'answer action danger']);
      expect(answers.map((button) => button.getAttribute('type'))).toEqual(['button', 'button']);
      // Its own answers: no ✓, no "Volver".
      expect(dialog()?.querySelectorAll('button')).toHaveLength(2);
      expect(url()).toBe('/my-events');
    });

    it('names the event by its title as written, never as markup', async () => {
      drafts().keep(halfMade('<b>Cena</b> & copas'));
      await render();
      await press(plus());
      const line = dialog()?.querySelector('p');
      expect(line?.querySelector('b')).toBeNull();
      expect(text(line)).toBe(
        '«<b>Cena</b> & copas» aún no está creado. Si empiezas otro, se borrará lo que llevas hecho.',
      );
    });

    it('asks the same without a title, naming it "Tu evento"', async () => {
      drafts().keep(halfMade('   '));
      await render();
      expect(plus().getAttribute('aria-haspopup')).toBe('dialog');
      await press(plus());
      expect(dialog()?.getAttribute('aria-label')).toBe('Tienes un evento a medias');
      expect(text(dialog()?.querySelector('p'))).toBe(
        'Tu evento aún no está creado. Si empiezas otro, se borrará lo que llevas hecho.',
      );
      await press(answer('Empezar otro'));
      expect(url()).toBe('/new');
      expect(drafts().opening()).toEqual(empty());
    });

    it('"Acabarlo" opens the wizard where it was left', async () => {
      await render();
      await press(plus());
      await press(answer('Acabarlo'));

      expect(url()).toBe('/new');
      expect(drafts().opening()).toEqual(halfMade());
    });

    it('"Empezar otro" deletes it and opens the wizard empty', async () => {
      await render();
      await press(plus());
      await press(answer('Empezar otro'));

      expect(url()).toBe('/new');
      expect(drafts().halfMade()).toBeNull();
      expect(drafts().opening()).toEqual(empty());
    });

    it('"Empezar otro" opens another draft: the same event made again is another one', async () => {
      await render();
      await press(plus());
      await press(answer('Empezar otro'));

      expect(drafts().opening().id).not.toBe(halfMade().id);
    });

    it('opens the wizard empty, with no question, once the event is created while its page is open', async () => {
      await render();
      drafts().created(drafts().toSend(halfMade()).idempotencyKey);
      await fixture.whenStable();

      expect(plus().hasAttribute('aria-haspopup')).toBe(false);
      await press(plus());
      expect(dialog()).toBeNull();
      expect(url()).toBe('/new');
      expect(drafts().opening()).toEqual(empty());
    });

    it('takes its question away once the event it names is created', async () => {
      await render();
      await press(plus());

      drafts().created(drafts().toSend(halfMade()).idempotencyKey);
      await fixture.whenStable();

      expect(dialog()).toBeNull();
      expect(url()).toBe('/my-events');
    });

    it('closed without an answer, stays on its page with the event kept, and asks again', async () => {
      await render();
      await press(plus());
      // Escape, a tap on the scrim or back on a phone: the browser closes the dialog.
      dialog()?.close();
      await fixture.whenStable();

      expect(dialog()).toBeNull();
      expect(url()).toBe('/my-events');
      expect(drafts().opening()).toEqual(halfMade());

      await press(plus());
      expect(dialog()?.hasAttribute('open')).toBe(true);
    });

    it('asked again before the page removed the question just closed, keeps the new one open', async () => {
      await render();
      await press(plus());
      // Escape closes the dialog at once, but the browser fires its `close` event in a later task:
      // Enter on the "+" comes in between.
      const closing = dialog();
      closing?.removeAttribute('open');
      plus().click();
      closing?.dispatchEvent(new Event('close'));
      await fixture.whenStable();

      expect(dialog()?.hasAttribute('open')).toBe(true);
      expect(dialog()).not.toBe(closing);
    });
  });
});
