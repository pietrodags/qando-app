import { ErrorHandler } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PublicEvent } from '@qando/contracts/public-events';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { VoteWelcome } from './vote-welcome';
import type { EmailFailure, EmailShown } from './voter-email';
import welcomeStyles from './vote-welcome.scss' with { loader: 'text' };
import { installTestScreen, type TestScreen } from '../../../test/media-queries';

const cenaDeVerano: PublicEvent = {
  title: 'Cena de verano',
  organizerName: 'pietro',
  note: 'Traed algo de picar.',
  deadline: '2026-07-01',
  timeZone: 'Europe/Madrid',
  voterIdentity: 'named',
  state: 'open',
  options: [
    {
      id: '6f1c2a0e-0000-4000-8000-000000000001',
      dates: { kind: 'single', date: '2026-07-06' },
      time: null,
    },
  ],
  confirmedOption: null,
};

const withTimes: PublicEvent = {
  ...cenaDeVerano,
  options: [
    ...cenaDeVerano.options,
    {
      id: '6f1c2a0e-0000-4000-8000-000000000002',
      dates: { kind: 'single', date: '2026-07-10' },
      time: { kind: 'single', at: '21:00' },
    },
  ],
};

describe('VoteWelcome', () => {
  let screen: TestScreen;
  let errors: unknown[];

  beforeEach(() => {
    // `AUTOFOCUS_QUERY` of `vote-welcome.ts`.
    screen = installTestScreen({ '(min-width: 650px)': true });
    errors = [];
    TestBed.configureTestingModule({
      imports: [VoteWelcome],
      providers: [
        provideI18n(),
        provideRouter([]),
        // Errors after rendering (the autofocus) reach the error handler instead of the test.
        {
          provide: ErrorHandler,
          useValue: { handleError: (error: unknown) => errors.push(error) },
        },
      ],
    });
  });

  async function render(event: PublicEvent): Promise<ComponentFixture<VoteWelcome>> {
    const fixture = TestBed.createComponent(VoteWelcome);
    fixture.componentRef.setInput('event', event);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<VoteWelcome>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(fixture: ComponentFixture<VoteWelcome>): string {
    return element(fixture).textContent.replace(/\s+/g, ' ').trim();
  }

  function nameField(fixture: ComponentFixture<VoteWelcome>): HTMLInputElement | null {
    return element(fixture).querySelector('input');
  }

  async function typeName(fixture: ComponentFixture<VoteWelcome>, name: string): Promise<void> {
    const field = nameField(fixture);
    if (!field) throw new Error('No name field');
    field.value = name;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  function choices(fixture: ComponentFixture<VoteWelcome>): HTMLButtonElement[] {
    return Array.from(element(fixture).querySelectorAll('button'));
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(welcomeStyles)).toEqual([]);
  });

  it('shows the title as the page heading', async () => {
    const fixture = await render(cenaDeVerano);

    expect(element(fixture).querySelector('h1')?.textContent.trim()).toBe('Cena de verano');
  });

  it('says nothing about an earlier vote by default', async () => {
    const fixture = await render(cenaDeVerano);

    expect(element(fixture).querySelector('.notice')).toBeNull();
  });

  it('tells a voter who voted before that the next step shows their answers', async () => {
    const fixture = TestBed.createComponent(VoteWelcome);
    fixture.componentRef.setInput('event', cenaDeVerano);
    fixture.componentRef.setInput('notice', 'alreadyVoted');
    await fixture.whenStable();

    const notice = element(fixture).querySelector('.deadline + .voter .notices > .notice');
    expect(notice?.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'Ya has votado. Si quieres cambiar tu voto, verás tus respuestas en el siguiente paso.',
    );
    expect(notice?.querySelector('strong')?.textContent).toBe('Ya has votado.');
    expect(notice?.getAttribute('role')).toBeNull();
  });

  it('says the options changed in a new alert, heard over the notice shown before', async () => {
    const fixture = TestBed.createComponent(VoteWelcome);
    fixture.componentRef.setInput('event', cenaDeVerano);
    fixture.componentRef.setInput('notice', 'unknownLink');
    await fixture.whenStable();
    const before = element(fixture).querySelector('.notice');

    fixture.componentRef.setInput('notice', 'optionsChanged');
    await fixture.whenStable();

    const alert = element(fixture).querySelector('.notice[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert).not.toBe(before);
  });

  it('warns at once, as the days step does, that the options changed', async () => {
    const fixture = TestBed.createComponent(VoteWelcome);
    fixture.componentRef.setInput('event', cenaDeVerano);
    fixture.componentRef.setInput('notice', 'optionsChanged');
    await fixture.whenStable();

    const notice = element(fixture).querySelector('.deadline + .voter .notices > .notice');
    expect(notice?.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'Las opciones han cambiado: vuelve a marcar tus preferencias.',
    );
    expect(notice?.querySelector('strong')?.textContent).toBe('Las opciones han cambiado:');
    expect(notice?.getAttribute('role')).toBe('alert');
  });

  it('warns that the private link holds no vote, and still lets the voter vote', async () => {
    const fixture = TestBed.createComponent(VoteWelcome);
    fixture.componentRef.setInput('event', {
      ...cenaDeVerano,
      voterIdentity: 'anonymous',
    });
    fixture.componentRef.setInput('notice', 'unknownLink');
    await fixture.whenStable();

    const notice = element(fixture).querySelector('.deadline + .voter .notices > .notice');
    expect(notice?.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'No encontramos ningún voto con este enlace. Comprueba que lo has copiado entero, o vota aquí.',
    );
    expect(notice?.getAttribute('role')).toBeNull();
    expect(choices(fixture).map((choice) => choice.disabled)).toEqual([false, false]);
  });

  it('asks the page for the next step when the voter wants to choose', async () => {
    const fixture = await render({ ...cenaDeVerano, voterIdentity: 'anonymous' });
    let chosen = 0;
    fixture.componentInstance.choose.subscribe(() => (chosen += 1));

    choices(fixture)[1]?.click();

    expect(chosen).toBe(1);
  });

  it('asks the page to send the quick vote when the voter fits in with the majority', async () => {
    const fixture = await render({ ...cenaDeVerano, voterIdentity: 'anonymous' });
    let quick = 0;
    fixture.componentInstance.quickVote.subscribe(() => (quick += 1));

    choices(fixture)[0]?.click();

    expect(quick).toBe(1);
  });

  it('disables both choices while the quick vote is on its way', async () => {
    const fixture = await render({ ...cenaDeVerano, voterIdentity: 'anonymous' });

    fixture.componentRef.setInput('sending', true);
    await fixture.whenStable();

    expect(choices(fixture).map((choice) => choice.disabled)).toEqual([true, true]);
  });

  it('says under the choices when the quick vote could not be sent', async () => {
    const fixture = await render({ ...cenaDeVerano, voterIdentity: 'anonymous' });
    expect(element(fixture).querySelector('[role="alert"]')).toBeNull();

    fixture.componentRef.setInput('quickVoteFailure', { kind: 'failed' });
    await fixture.whenStable();

    const error = element(fixture).querySelector('.choices + .send-error [role="alert"]');
    expect(error?.textContent.trim()).toBe('No se ha podido enviar tu voto. Inténtalo de nuevo.');
    expect(choices(fixture).map((choice) => choice.disabled)).toEqual([false, false]);
  });

  it('holds both choices while the API limits the requests, saying for how long', async () => {
    const fixture = await render({ ...cenaDeVerano, voterIdentity: 'anonymous' });

    fixture.componentRef.setInput('quickVoteFailure', { kind: 'limited', seconds: 42 });
    await fixture.whenStable();

    expect(element(fixture).querySelector('.choices + .send-error')?.textContent).toContain(
      'Podrás enviar tu voto en 42 s.',
    );
    expect(choices(fixture).map((choice) => choice.disabled)).toEqual([true, true]);

    fixture.componentRef.setInput('quickVoteFailure', { kind: 'limited', seconds: 0 });
    await fixture.whenStable();

    expect(element(fixture).querySelector('.send-error')?.textContent.trim()).toBe('');
    expect(choices(fixture).map((choice) => choice.disabled)).toEqual([false, false]);
  });

  it('offers "Privacidad y condiciones" under the choices, before any vote is sent', async () => {
    const fixture = await render(cenaDeVerano);

    const privacy = element(fixture).querySelector('.choices + .send-error + .privacy');
    expect(privacy?.querySelector('app-privacy-link a')?.textContent.trim()).toBe(
      'Privacidad y condiciones',
    );
  });

  it('says the organizer proposed dates, with the name capitalised and in bold', async () => {
    const fixture = await render(cenaDeVerano);

    expect(text(fixture)).toContain('Pietro ha propuesto unas fechas.');
    expect(element(fixture).querySelector('strong')?.textContent).toBe('Pietro');
  });

  it('says the organizer proposed dates and times when an option has a time', async () => {
    const fixture = await render(withTimes);

    expect(text(fixture)).toContain('Pietro ha propuesto unas fechas y horarios.');
  });

  it('shows the organizer name as text, never as markup', async () => {
    const fixture = await render({ ...cenaDeVerano, organizerName: '<i>ana</i>' });

    expect(element(fixture).querySelector('strong')?.textContent).toBe('<i>ana</i>');
    expect(element(fixture).querySelector('strong i')).toBeNull();
  });

  it('quotes the note after "Y dice…"', async () => {
    const fixture = await render(cenaDeVerano);

    expect(text(fixture)).toContain('Y dice…—Traed algo de picar.');
  });

  it('leaves out "Y dice…" when there is no note', async () => {
    const fixture = await render({ ...cenaDeVerano, note: null });

    expect(text(fixture)).not.toContain('Y dice');
  });

  it('gives the deadline as a long date in bold', async () => {
    const fixture = await render(cenaDeVerano);

    expect(text(fixture)).toContain(
      'Tienes hasta el 1 de julio de 2026 para decidir junto a los demás.',
    );
    expect(Array.from(element(fixture).querySelectorAll('strong'), (b) => b.textContent)).toContain(
      '1 de julio de 2026',
    );
  });

  describe('on a named event', () => {
    it('asks for the name in a labelled field', async () => {
      const fixture = await render(cenaDeVerano);

      const field = nameField(fixture);
      expect(field?.labels?.[0]?.textContent.trim()).toBe('Escribe tu nombre para votar');
      expect(field?.autocomplete).toBe('name');
      // The browser's maxlength counts UTF-16 units: it would cut names the rule accepts.
      expect(field?.hasAttribute('maxlength')).toBe(false);
    });

    it('offers both choices, disabled until the name has two characters', async () => {
      const fixture = await render(cenaDeVerano);
      expect(choices(fixture).map((button) => button.textContent.trim())).toEqual([
        'Me adapto a lo que elija la mayoría…',
        'Quiero elegir mis preferencias…',
      ]);
      expect(choices(fixture).every((button) => button.disabled)).toBe(true);

      await typeName(fixture, '  A  ');
      expect(choices(fixture).every((button) => button.disabled)).toBe(true);

      await typeName(fixture, 'Li');
      expect(choices(fixture).every((button) => !button.disabled)).toBe(true);

      await typeName(fixture, 'L');
      expect(choices(fixture).every((button) => button.disabled)).toBe(true);
    });

    it('stops the name at thirty characters as the voter sees them, so it never blocks the choices', async () => {
      const fixture = await render(cenaDeVerano);
      // Thirty characters, the "é" written as "e" plus a combining accent: 31 UTF-16 units.
      const thirty = 'Jose\u0301 Maria de los Angeles Vera';

      await typeName(fixture, thirty);
      expect(nameField(fixture)?.value).toBe(thirty);
      expect(choices(fixture).every((button) => !button.disabled)).toBe(true);

      await typeName(fixture, `${thirty}x`);
      expect(nameField(fixture)?.value).toBe(thirty);
      expect(fixture.componentInstance.name()).toBe(thirty);
      expect(choices(fixture).every((button) => !button.disabled)).toBe(true);
    });

    it('still checks a longer name the page holds', async () => {
      const fixture = await render(cenaDeVerano);

      fixture.componentInstance.name.set('a'.repeat(31));
      await fixture.whenStable();

      expect(nameField(fixture)?.value).toBe('a'.repeat(31));
      expect(choices(fixture).every((button) => button.disabled)).toBe(true);
    });

    it('shows the name the page holds, so it is kept when the voter comes back to step 1', async () => {
      const fixture = await render(cenaDeVerano);

      fixture.componentInstance.name.set('Luis');
      await fixture.whenStable();

      expect(nameField(fixture)?.value).toBe('Luis');
      expect(choices(fixture).every((button) => !button.disabled)).toBe(true);
    });

    it('draws the name the same from the first character, valid or not', async () => {
      const fixture = await render(cenaDeVerano);
      const look = (): string => nameField(fixture)?.className ?? '';
      const empty = look();

      await typeName(fixture, 'L');
      expect(look()).toBe(empty);

      await typeName(fixture, 'Luis');
      expect(look()).toBe(empty);
    });

    it('shares the typed name with the page', async () => {
      const fixture = await render(cenaDeVerano);

      await typeName(fixture, 'Luis');

      expect(fixture.componentInstance.name()).toBe('Luis');
    });

    it('puts the cursor in the field from 650 px', async () => {
      const fixture = await render(cenaDeVerano);

      expect(document.activeElement).toBe(nameField(fixture));
    });

    it('leaves the cursor where the person put it before the page arrived, as on the account menu’s button', async () => {
      const elsewhere = document.createElement('button');
      document.body.append(elsewhere);
      elsewhere.focus();

      try {
        const fixture = await render(cenaDeVerano);

        expect(document.activeElement).toBe(elsewhere);
        expect(document.activeElement).not.toBe(nameField(fixture));
      } finally {
        elsewhere.remove();
      }
    });

    it('leaves the cursor out on a phone, where the keyboard would cover the note', async () => {
      screen.set('(min-width: 650px)', false);
      const fixture = await render(cenaDeVerano);

      expect(document.activeElement).not.toBe(nameField(fixture));
    });
  });

  describe('on an anonymous event', () => {
    it('does not ask for a name and says the vote is anonymous', async () => {
      const fixture = await render({
        ...cenaDeVerano,
        voterIdentity: 'anonymous',
      });

      expect(nameField(fixture)).toBeNull();
      expect(text(fixture)).toContain(
        'Votación anónima: no se te pedirá el nombre y tu voto no lo llevará.',
      );
    });

    it('has no field to put the cursor in, even from 650 px', async () => {
      await render({ ...cenaDeVerano, voterIdentity: 'anonymous' });

      expect(document.activeElement).toBe(document.body);
      expect(errors).toEqual([]);
    });

    it('enables both choices at once', async () => {
      const fixture = await render({
        ...cenaDeVerano,
        voterIdentity: 'anonymous',
      });

      expect(choices(fixture)).toHaveLength(2);
      expect(choices(fixture).every((button) => !button.disabled)).toBe(true);
    });
  });

  describe('on an event that asks for the email', () => {
    const cenaConEmail: PublicEvent = { ...cenaDeVerano, voterIdentity: 'verified' };
    const empty: EmailShown = { kind: 'field', email: '' };
    const anas = { kind: 'account', email: 'ana@example.com', voted: false, found: false } as const;
    const confirmed: EmailShown = { kind: 'read', email: 'ana@example.com' };

    async function renderAsking(email: EmailShown): Promise<ComponentFixture<VoteWelcome>> {
      const fixture = TestBed.createComponent(VoteWelcome);
      fixture.componentRef.setInput('event', cenaConEmail);
      fixture.componentRef.setInput('name', 'Ana');
      fixture.componentRef.setInput('email', email);
      await fixture.whenStable();
      return fixture;
    }

    function emailField(fixture: ComponentFixture<VoteWelcome>): HTMLInputElement | null {
      return element(fixture).querySelector('input[type="email"]');
    }

    function choice(fixture: ComponentFixture<VoteWelcome>, name: RegExp): HTMLButtonElement {
      const found = choices(fixture).find((button) => name.test(button.textContent));
      if (!found) throw new Error(`No button named ${String(name)}`);
      return found;
    }

    function pressed(fixture: ComponentFixture<VoteWelcome>): string[] {
      const heard: string[] = [];
      fixture.componentInstance.choose.subscribe(() => heard.push('choose'));
      fixture.componentInstance.quickVote.subscribe(() => heard.push('quickVote'));
      return heard;
    }

    it('asks for it under the name, saying what it is for and who will not see it', async () => {
      const fixture = await renderAsking(empty);

      const field = emailField(fixture);
      const label = element(fixture).querySelector(`label[for="${field?.id ?? ''}"]`);
      expect(label?.textContent.trim()).toBe('Escribe tu email');
      expect(field?.getAttribute('autocomplete')).toBe('email');
      expect(field?.value).toBe('');
      const hint = document.getElementById(field?.getAttribute('aria-describedby') ?? '');
      expect(hint?.textContent.trim()).toBe(
        'Te enviaremos un código para confirmarlo. Pietro no verá tu email.',
      );
      expect(nameField(fixture)?.id).toBe('voter-name');
    });

    it('offers "Privacidad y condiciones" once, beside what it says of the email', async () => {
      const fixture = await renderAsking(empty);

      const links = element(fixture).querySelectorAll('app-privacy-link');
      expect(links).toHaveLength(1);
      expect(links[0]?.closest('.said')).not.toBeNull();
    });

    it('offers both choices once there is a name and something typed as the email', async () => {
      const fixture = await renderAsking(empty);
      expect(choice(fixture, /Me adapto/).disabled).toBe(true);
      expect(choice(fixture, /Quiero elegir/).disabled).toBe(true);

      fixture.componentRef.setInput('email', { kind: 'field', email: ' ' });
      await fixture.whenStable();
      expect(choice(fixture, /Me adapto/).disabled).toBe(true);

      fixture.componentRef.setInput('email', { kind: 'field', email: 'ana' });
      await fixture.whenStable();
      expect(choice(fixture, /Me adapto/).disabled).toBe(false);
      expect(choice(fixture, /Quiero elegir/).disabled).toBe(false);

      await typeName(fixture, 'A');
      expect(choice(fixture, /Me adapto/).disabled).toBe(true);
    });

    it('tells the page what is typed in the field, and shows what the page holds', async () => {
      const fixture = await renderAsking({ kind: 'field', email: 'ana@exa' });
      const typed: string[] = [];
      fixture.componentInstance.emailTyped.subscribe((email) => typed.push(email));

      const field = emailField(fixture);
      if (!field) throw new Error('No email field');
      expect(field.value).toBe('ana@exa');
      field.value = 'ana@example.com';
      field.dispatchEvent(new Event('input'));

      expect(typed).toEqual(['ana@example.com']);
    });

    it.each([/Me adapto/, /Quiero elegir/])(
      'refuses what is not an address as %s is pressed, the cursor in its field',
      async (name) => {
        const fixture = await renderAsking({ kind: 'field', email: 'ana@example' });
        const heard = pressed(fixture);
        expect(element(fixture).querySelector('[role="alert"]')).toBeNull();

        choice(fixture, name).click();
        await fixture.whenStable();

        expect(heard).toEqual([]);
        const alert = element(fixture).querySelector('[role="alert"]');
        expect(alert?.textContent.trim()).toBe(
          'Revisa el email: no parece una dirección completa.',
        );
        const field = emailField(fixture);
        expect(field?.getAttribute('aria-invalid')).toBe('true');
        expect(field?.getAttribute('aria-describedby')).toBe(alert?.id);
        expect(document.activeElement).toBe(field);
      },
    );

    it('says no more that the email was refused once another is typed', async () => {
      const fixture = await renderAsking({ kind: 'field', email: 'ana@example' });
      choice(fixture, /Me adapto/).click();
      await fixture.whenStable();

      emailField(fixture)?.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      expect(element(fixture).querySelector('[role="alert"]')).toBeNull();
      expect(emailField(fixture)?.getAttribute('aria-invalid')).toBeNull();
    });

    it('goes on the way chosen with an address', async () => {
      const fixture = await renderAsking({ kind: 'field', email: ' Ana@example.com ' });
      const heard = pressed(fixture);

      choice(fixture, /Me adapto/).click();
      choice(fixture, /Quiero elegir/).click();

      expect(heard).toEqual(['quickVote', 'choose']);
    });

    it('leaves the email as it was sent while its code is on its way', async () => {
      const fixture = await renderAsking({ kind: 'field', email: 'ana@example.com' });
      expect(emailField(fixture)?.readOnly).toBe(false);

      fixture.componentRef.setInput('sending', true);
      await fixture.whenStable();

      expect(emailField(fixture)?.readOnly).toBe(true);
    });

    it('reads the email of the account signed in, which needs no code', async () => {
      const fixture = await renderAsking(anas);
      const heard = pressed(fixture);

      expect(emailField(fixture)).toBeNull();
      expect(text(fixture)).toContain(
        'ana@example.com ¿No eres tú? Cerrar sesión Pietro no verá tu email.',
      );
      expect(text(fixture)).not.toContain('código');
      choice(fixture, /Me adapto/).click();
      expect(heard).toEqual(['quickVote']);
    });

    it('says who will not see it no more once the account has voted', async () => {
      const fixture = await renderAsking({ ...anas, voted: true });

      expect(text(fixture)).toContain('ana@example.com ¿No eres tú? Cerrar sesión');
      expect(text(fixture)).not.toContain('Pietro no verá tu email.');
    });

    it('asks for the session to be ended, and changes nothing itself', async () => {
      const fixture = await renderAsking(anas);
      let asked = 0;
      fixture.componentInstance.signOut.subscribe(() => (asked += 1));

      choice(fixture, /Cerrar sesión/).click();
      await fixture.whenStable();

      expect(asked).toBe(1);
      expect(text(fixture)).toContain('ana@example.com');
    });

    it.each([
      ['name, when there is none', '', nameField],
      ['email, when there is one', 'Marcos', emailField],
    ])('puts the cursor in the %s', async (_field, name, field) => {
      const fixture = await renderAsking(empty);
      fixture.componentRef.setInput('name', name);
      await fixture.whenStable();
      nameField(fixture)?.blur();

      fixture.componentInstance.focusFirstEmpty();

      expect(document.activeElement).toBe(field(fixture));
    });

    it('leaves the cursor where the person has put it', async () => {
      const fixture = await renderAsking(empty);
      emailField(fixture)?.focus();

      fixture.componentInstance.focusFirstEmpty();

      expect(document.activeElement).toBe(emailField(fixture));
    });

    it('reads the email confirmed', async () => {
      const fixture = await renderAsking(confirmed);

      expect(emailField(fixture)).toBeNull();
      expect(text(fixture)).toContain('ana@example.com ¿No es tu email? Cambiar email');
      expect(text(fixture)).not.toContain('Pietro no verá tu email.');
      expect(element(fixture).querySelector('.choices ~ .privacy app-privacy-link')).not.toBeNull();
    });

    it('asks for another email on request, the cursor in its field', async () => {
      const fixture = await renderAsking(confirmed);
      let asked = 0;
      fixture.componentInstance.otherEmail.subscribe(() => {
        asked += 1;
        fixture.componentRef.setInput('email', empty);
      });

      const change = choice(fixture, /Cambiar email/);
      change.focus();
      change.click();
      await fixture.whenStable();

      expect(asked).toBe(1);
      expect(document.activeElement).toBe(emailField(fixture));
    });

    it('asks for no email where this browser holds a vote, but to vote with another', async () => {
      const fixture = await renderAsking({ kind: 'kept' });

      expect(emailField(fixture)).toBeNull();
      expect(text(fixture)).toContain('¿No eres tú? Votar con otro email');
      expect(choice(fixture, /Me adapto/).disabled).toBe(false);
    });

    it('puts the cursor in the name, which is another’s too, to vote with another email', async () => {
      const fixture = await renderAsking({ kind: 'kept' });
      fixture.componentInstance.otherEmail.subscribe(() => {
        fixture.componentRef.setInput('email', empty);
        fixture.componentRef.setInput('name', '');
      });

      choice(fixture, /Votar con otro email/).click();
      await fixture.whenStable();

      expect(document.activeElement).toBe(nameField(fixture));
    });

    it.each([anas, confirmed, { kind: 'kept' } satisfies EmailShown])(
      'does not change the email while the vote is on its way ($kind)',
      async (email) => {
        const fixture = await renderAsking(email);

        fixture.componentRef.setInput('sending', true);
        await fixture.whenStable();

        expect(choice(fixture, /(email|Cerrar sesión)\s*$/).disabled).toBe(true);
      },
    );

    it.each<[EmailFailure, string]>([
      [
        { of: 'code', failure: { kind: 'failed' } },
        'No hemos podido enviarte el código. Inténtalo de nuevo.',
      ],
      [
        { of: 'confirmation', failure: { kind: 'failed' } },
        'No hemos podido confirmar tu email. Inténtalo de nuevo.',
      ],
    ])('says why the email could not be confirmed, to try again: %o', async (failure, said) => {
      const fixture = await renderAsking({ kind: 'field', email: 'ana@example.com' });

      fixture.componentRef.setInput('emailFailure', failure);
      await fixture.whenStable();

      expect(element(fixture).querySelector('[role="alert"]')?.textContent.trim()).toBe(said);
      expect(choice(fixture, /Me adapto/).disabled).toBe(false);
    });

    it.each<[EmailFailure['of'], string]>([
      ['code', 'Has pedido demasiados códigos. Podrás pedir otro en 42 s.'],
      [
        'confirmation',
        'Hay demasiadas visitas desde tu red en este momento. Podrás probar de nuevo en 42 s.',
      ],
    ])('holds both choices while the API limits the %s, saying for how long', async (of, said) => {
      const fixture = await renderAsking({ kind: 'field', email: 'ana@example.com' });

      fixture.componentRef.setInput('emailFailure', {
        of,
        failure: { kind: 'limited', seconds: 42 },
      } satisfies EmailFailure);
      await fixture.whenStable();

      expect(text(fixture)).toContain(said);
      expect(choice(fixture, /Me adapto/).disabled).toBe(true);
      expect(choice(fixture, /Quiero elegir/).disabled).toBe(true);
    });

    it('tells at once of the vote found, before it is replaced', async () => {
      const fixture = await renderAsking(confirmed);

      fixture.componentRef.setInput('notice', 'emailVoted');
      await fixture.whenStable();

      const notice = element(fixture).querySelector('.deadline + .voter .notices > .notice');
      expect(notice?.textContent.replace(/\s+/g, ' ').trim()).toBe(
        'Ya has votado con este email. Si quieres cambiar tu voto, verás tus respuestas en el siguiente paso.',
      );
      expect(notice?.querySelector('strong')?.textContent).toBe('Ya has votado con este email.');
      expect(notice?.getAttribute('role')).toBe('alert');
    });

    it('says the same of the vote known as the page opens, interrupting nobody', async () => {
      const fixture = await renderAsking({ ...anas, voted: true });

      fixture.componentRef.setInput('notice', 'accountVoted');
      await fixture.whenStable();

      const notice = element(fixture).querySelector('.deadline + .voter .notices > .notice');
      expect(notice?.textContent).toContain('Ya has votado con este email.');
      expect(notice?.hasAttribute('role')).toBe(false);
    });

    it('warns at once that the vote was not sent when its email has to be confirmed again', async () => {
      const fixture = await renderAsking(empty);

      fixture.componentRef.setInput('notice', 'emailLost');
      await fixture.whenStable();

      const notice = element(fixture).querySelector('.deadline + .voter .notices > .notice');
      expect(notice?.textContent.replace(/\s+/g, ' ').trim()).toBe(
        'Tu voto no se ha enviado. Vuelve a confirmar tu email para votar.',
      );
      expect(notice?.getAttribute('role')).toBe('alert');
    });
  });
});
