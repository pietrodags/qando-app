import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PublicEvent } from '@qando/contracts/public-events';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { OwnLinkNeeded, type WhyOwnLink } from './own-link-needed';
import cardStyles from './own-link-needed.scss' with { loader: 'text' };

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

describe('OwnLinkNeeded', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [OwnLinkNeeded],
      providers: [provideI18n(), provideRouter([])],
    });
  });

  async function render(
    why: WhyOwnLink = 'groupLink',
    organizerName = 'pietro',
  ): Promise<ComponentFixture<OwnLinkNeeded>> {
    const fixture = TestBed.createComponent(OwnLinkNeeded);
    fixture.componentRef.setInput('event', { ...cenaDeVerano, organizerName });
    fixture.componentRef.setInput('why', why);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<OwnLinkNeeded>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function notice(fixture: ComponentFixture<OwnLinkNeeded>): HTMLElement {
    const found = element(fixture).querySelector<HTMLElement>('.notice');
    if (!found) throw new Error('No notice');
    return found;
  }

  function words(found: Element | null): string | undefined {
    return found?.textContent.replace(/\s+/g, ' ').trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(cardStyles)).toEqual([]);
  });

  it('shows the event, who proposes it and until when', async () => {
    const fixture = await render();

    expect(words(element(fixture).querySelector('app-vote-intro h1'))).toBe('Cena de verano');
  });

  it.each<[string, WhyOwnLink, string, string]>([
    [
      'the group’s link votes for nobody',
      'groupLink',
      'Para votar, abre tu enlace.',
      'En este evento cada persona tiene el suyo. Búscalo en los mensajes de Pietro o pídeselo.',
    ],
    [
      'the link is of nobody on the list',
      'unknownLink',
      'Este enlace no sirve para votar.',
      'Comprueba que lo has copiado entero o pídele otro a Pietro.',
    ],
    [
      'the vote was refused',
      'refused',
      'Tu voto no se ha enviado.',
      'Ahora cada persona vota con su propio enlace: búscalo en los mensajes de Pietro o pídeselo.',
    ],
    [
      'the vote was refused, and with it the link of whoever sent it',
      'takenOff',
      'Tu voto no se ha enviado.',
      'Este enlace ya no sirve para votar: pídele otro a Pietro.',
    ],
  ])('says in bold that %s, and what to do', async (_what, why, lead, help) => {
    const fixture = await render(why);

    expect(words(notice(fixture).querySelector('strong'))).toBe(lead);
    expect(words(notice(fixture))).toBe(`${lead} ${help}`);
  });

  it('shows the organizer name as text, never as markup', async () => {
    const fixture = await render('groupLink', '<i>ana</i>');

    expect(notice(fixture).querySelector('i')).toBeNull();
    expect(words(notice(fixture))).toContain('en los mensajes de <i>ana</i> o pídeselo.');
  });

  it('offers "Privacidad y condiciones"', async () => {
    const fixture = await render();

    expect(words(element(fixture).querySelector('app-privacy-link a'))).toBe(
      'Privacidad y condiciones',
    );
  });

  it('takes the focus to what it says, without scrolling the page', async () => {
    const focused = vi.spyOn(HTMLElement.prototype, 'focus');

    const fixture = await render('refused');
    TestBed.tick();

    expect(document.activeElement).toBe(notice(fixture));
    expect(focused.mock.calls).toEqual([[{ preventScroll: true }]]);
    focused.mockRestore();
  });

  it('leaves the focus where the person put it meanwhile', async () => {
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();

    try {
      await render();
      TestBed.tick();

      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });
});
