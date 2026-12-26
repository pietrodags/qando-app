import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { OrganizerNameField } from './organizer-name-field';
import fieldStyles from './organizer-name-field.scss' with { loader: 'text' };

describe('OrganizerNameField', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [OrganizerNameField],
      providers: [provideI18n()],
    });
  });

  async function render(name = ''): Promise<ComponentFixture<OrganizerNameField>> {
    const fixture = TestBed.createComponent(OrganizerNameField);
    fixture.componentRef.setInput('name', name);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<OrganizerNameField>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function input(fixture: ComponentFixture<OrganizerNameField>): HTMLInputElement {
    const field = element(fixture).querySelector('input');
    if (!field) throw new Error('No field');
    return field;
  }

  async function type(fixture: ComponentFixture<OrganizerNameField>, value: string): Promise<void> {
    input(fixture).value = value;
    input(fixture).dispatchEvent(new InputEvent('input'));
    await fixture.whenStable();
  }

  function said(fixture: ComponentFixture<OrganizerNameField>): string | null {
    const id = input(fixture).getAttribute('aria-describedby');
    return id === null
      ? null
      : (element(fixture).querySelector(`#${id}`)?.textContent.trim() ?? '');
  }

  async function refuse(fixture: ComponentFixture<OrganizerNameField>): Promise<void> {
    fixture.componentRef.setInput('refused', true);
    await fixture.whenStable();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(fieldStyles)).toEqual([]);
  });

  it('asks the name with its label, offering the one the browser knows, without an example', async () => {
    const fixture = await render();

    expect(element(fixture).querySelectorAll('input')).toHaveLength(1);
    expect(
      element(fixture)
        .querySelector(`label[for="${input(fixture).id}"]`)
        ?.textContent.trim(),
    ).toBe('Tu nombre, para comunicárselo a los demás.');
    expect(input(fixture).autocomplete).toBe('name');
    expect(input(fixture).hasAttribute('placeholder')).toBe(false);
  });

  it('stops at 30 characters as people see them', async () => {
    const fixture = await render();
    // A family emoji is 11 code units: the browser's maxlength would have cut it, or refused it.
    const name = `${'a'.repeat(29)}👨‍👩‍👧‍👦`;

    await type(fixture, `${name}x`);

    expect(input(fixture).maxLength).toBe(-1);
    expect(input(fixture).value).toBe(name);
    expect(fixture.componentInstance.name()).toBe(name);
  });

  it('shows the name it holds, and gives what is typed as typed', async () => {
    const fixture = await render('Ana');
    expect(input(fixture).value).toBe('Ana');

    await type(fixture, ' Anita ');

    expect(fixture.componentInstance.name()).toBe(' Anita ');
  });

  it('marks a name with no check, and says nothing under it until it is refused', async () => {
    const fixture = await render('Ana');

    expect(element(fixture).querySelector('svg, .check')).toBeNull();
    expect(said(fixture)).toBeNull();
    expect(input(fixture).hasAttribute('aria-invalid')).toBe(false);
  });

  describe('refused', () => {
    it('says under it, in red, that the name is to be written', async () => {
      const fixture = await render();

      await refuse(fixture);

      expect(said(fixture)).toBe('Escribe tu nombre.');
      expect(input(fixture).getAttribute('aria-invalid')).toBe('true');
      const line = element(fixture).querySelector('.error[role="alert"]');
      expect(line?.textContent.trim()).toBe('Escribe tu nombre.');
    });

    it('keeps the room of the longest it can say while it says nothing, unseen and unheard', async () => {
      const fixture = await render();

      const kept = Array.from(
        element(fixture).querySelectorAll<HTMLElement>('.room > [aria-hidden="true"]'),
      );
      expect(kept.map((line) => line.textContent.trim())).toEqual([
        'Escribe tu nombre.',
        'Tu nombre necesita al menos 2 letras.',
      ]);
      for (const line of kept) expect(getComputedStyle(line).visibility).toBe('hidden');
    });

    it('says a name of one letter is too short', async () => {
      const fixture = await render(' A ');

      await refuse(fixture);

      expect(said(fixture)).toBe('Tu nombre necesita al menos 2 letras.');
    });

    it('says it no more once the organizer types, and tells the holder', async () => {
      const fixture = await render();
      await refuse(fixture);

      await type(fixture, 'A');

      expect(fixture.componentInstance.refused()).toBe(false);
      expect(said(fixture)).toBeNull();
      expect(input(fixture).hasAttribute('aria-invalid')).toBe(false);
    });
  });

  it('has the look of the last step’s fields, or of the code’s when told so', async () => {
    const fixture = await render();
    expect(element(fixture).classList.contains('code')).toBe(false);

    fixture.componentRef.setInput('look', 'code');
    await fixture.whenStable();

    expect(element(fixture).classList.contains('code')).toBe(true);
  });

  it('takes the cursor when asked to', async () => {
    const fixture = await render();

    fixture.componentInstance.focus();

    expect(document.activeElement).toBe(input(fixture));
  });
});
