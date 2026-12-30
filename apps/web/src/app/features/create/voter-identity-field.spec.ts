import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { VoterIdentity } from '@qando/domain';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { VoterIdentityField } from './voter-identity-field';
import fieldStyles from './voter-identity-field.scss' with { loader: 'text' };

@Component({
  imports: [VoterIdentityField],
  template: `<app-voter-identity-field [(value)]="value" />`,
})
class Host {
  readonly value = signal<VoterIdentity>('named');
}

const said = (found: Element | null | undefined): string =>
  found?.textContent.trim().replace(/\s+/g, ' ') ?? 'none';

describe('VoterIdentityField', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    installTestScreen({ '(prefers-reduced-motion: reduce)': true });
    TestBed.configureTestingModule({ imports: [Host], providers: [provideI18n()] });
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  function element(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function choices(): HTMLLabelElement[] {
    return Array.from(element().querySelectorAll<HTMLLabelElement>('[role="radiogroup"] label'));
  }

  function radio(name: string): HTMLInputElement {
    const found = choices().find((choice) => said(choice) === name);
    const input = found?.querySelector<HTMLInputElement>('input[type="radio"]');
    if (!input) throw new Error(`No choice "${name}"`);
    return input;
  }

  async function choose(name: string): Promise<void> {
    radio(name).click();
    await fixture.whenStable();
  }

  function info(): HTMLButtonElement {
    const found = element().querySelector<HTMLButtonElement>('button');
    if (!found) throw new Error('No button');
    return found;
  }

  async function pressInfo(): Promise<void> {
    info().click();
    await fixture.whenStable();
  }

  function describedAs(name: string): string | null {
    const id = radio(name).getAttribute('aria-describedby');
    return id === null ? null : said(element().querySelector(`#${id}`));
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(fieldStyles)).toEqual([]);
  });

  it('asks how the organizer wants them to vote, with three ways, each asking for more', () => {
    const group = element().querySelector('[role="radiogroup"]');
    const question = element().querySelector(`#${group?.getAttribute('aria-labelledby') ?? 'no'}`);

    expect(said(question)).toBe('¿Cómo quieres que voten?');
    expect(choices().map(said)).toEqual(['Anónimo', 'Con nombre', 'Con nombre y email']);
  });

  it('shows the way it is given, and that one alone', async () => {
    const chosen = (): string[] =>
      choices()
        .filter((choice) => choice.classList.contains('chosen'))
        .map(said);
    expect(chosen()).toEqual(['Con nombre']);
    expect(radio('Con nombre').checked).toBe(true);

    fixture.componentInstance.value.set('verified');
    await fixture.whenStable();

    expect(chosen()).toEqual(['Con nombre y email']);
    expect(radio('Con nombre y email').checked).toBe(true);
    expect(radio('Con nombre').checked).toBe(false);
  });

  it.each<[string, VoterIdentity]>([
    ['Anónimo', 'anonymous'],
    ['Con nombre y email', 'verified'],
  ])('gives the way pressed: %s', async (name, identity) => {
    await choose(name);

    expect(fixture.componentInstance.value()).toBe(identity);
  });

  it('gives the way asked for again after another', async () => {
    await choose('Anónimo');
    await choose('Con nombre');

    expect(fixture.componentInstance.value()).toBe('named');
  });

  it('moves among the three ways with the arrow keys, as one group', () => {
    const names = choices().map((choice) => choice.querySelector('input')?.name);

    expect(new Set(names).size).toBe(1);
    expect(names[0]).toBeTruthy();
  });

  describe('its drawing', () => {
    const pointAt = (): string => element().querySelector<HTMLElement>('.point')?.style.left ?? '';
    const near = (selector: string): number[] =>
      Array.from(element().querySelectorAll(selector)).flatMap((one, at) =>
        one.classList.contains('near') ? [at] : [],
      );

    async function pointer(type: string, name: string, pointerType: string): Promise<void> {
      const event = new Event(type);
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      radio(name).closest('label')?.dispatchEvent(event);
      await fixture.whenStable();
    }

    it('has its point on the way chosen', async () => {
      expect(pointAt()).toBe('50%');

      fixture.componentInstance.value.set('anonymous');
      await fixture.whenStable();
      expect(pointAt()).toMatch(/^16\.6/);

      await choose('Con nombre y email');
      expect(pointAt()).toMatch(/^83\.3/);
    });

    it.each(['mouse', 'pen'])(
      'answers on its name and on its ground to a %s over a way not chosen',
      async (pointerType) => {
        await pointer('pointerenter', 'Con nombre y email', pointerType);
        expect(near('.spot')).toEqual([2]);
        expect(near('label')).toEqual([2]);

        await pointer('pointerleave', 'Con nombre y email', pointerType);
        expect(near('.spot')).toEqual([]);
        expect(near('label')).toEqual([]);
      },
    );

    it('does not answer to a finger, which leaves nothing over it', async () => {
      await pointer('pointerenter', 'Con nombre y email', 'touch');

      expect(near('.spot')).toEqual([]);
      expect(near('label')).toEqual([]);
    });

    it('does not answer over the way chosen, nor once the way under the mouse is chosen', async () => {
      await pointer('pointerenter', 'Con nombre', 'mouse');
      expect(near('.spot, label')).toEqual([]);

      await pointer('pointerleave', 'Con nombre', 'mouse');
      await pointer('pointerenter', 'Anónimo', 'mouse');
      expect(near('label')).toEqual([0]);

      await choose('Anónimo');
      expect(near('.spot, label')).toEqual([]);
    });
  });

  describe('what the way chosen asks of the voters', () => {
    const shown = (): string[] =>
      Array.from(element().querySelectorAll('.asks .shown'), (sentence) => said(sentence));

    it('is closed until its button is pressed, and closes with it', async () => {
      expect(info().getAttribute('aria-label')).toBe('Qué supone cada opción');
      expect(info().getAttribute('type')).toBe('button');
      expect(info().getAttribute('aria-expanded')).toBe('false');
      expect(element().querySelector('.asks')).toBeNull();
      expect(describedAs('Con nombre')).toBeNull();

      await pressInfo();
      expect(info().getAttribute('aria-expanded')).toBe('true');
      expect(element().querySelector('.asks')).not.toBeNull();

      await pressInfo();
      expect(info().getAttribute('aria-expanded')).toBe('false');
      expect(element().querySelector('.asks')).toBeNull();
      expect(describedAs('Con nombre')).toBeNull();
    });

    it('describes each way while it is open', async () => {
      await pressInfo();

      expect(describedAs('Anónimo')).toBe('Votan directamente, sin dar ningún dato.');
      expect(describedAs('Con nombre')).toBe('Escriben su nombre y votan.');
      expect(describedAs('Con nombre y email')).toBe(
        'Escriben su nombre y su email, y lo confirman con un código.',
      );
    });

    it('shows the sentence of the way chosen alone, and stays open as another is chosen', async () => {
      await pressInfo();
      expect(shown()).toEqual(['Escriben su nombre y votan.']);

      await choose('Con nombre y email');
      expect(shown()).toEqual(['Escriben su nombre y su email, y lo confirman con un código.']);

      await choose('Anónimo');
      expect(shown()).toEqual(['Votan directamente, sin dar ningún dato.']);
    });
  });
});
