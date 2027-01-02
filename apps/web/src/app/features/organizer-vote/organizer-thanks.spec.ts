import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ManagedEvent } from '@qando/contracts/management';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { ShareLinks } from '../../shared/ui/share-links';
import { By } from '@angular/platform-browser';
import { literalValues } from '../../../styles/token-usage';
import { OrganizerThanks } from './organizer-thanks';
import thanksStyles from './organizer-thanks.scss' with { loader: 'text' };

const cena: ManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [],
  confirmedOption: null,
  voterIdentity: 'named',
  voterList: null,
  voters: 1,
  organizerVote: null,
  recommendedOptionIds: [],
  participationId: 'k3Jd9aB2cD4eF6gH8iJ0kL',
  resultsId: 'Qw7p2aB2cD4eF6gH8iJ0kL',
  emails: [],
};

describe('OrganizerThanks', () => {
  let fixture: ComponentFixture<OrganizerThanks>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [OrganizerThanks],
      providers: [provideI18n(), provideRouter([])],
    });
    fixture = TestBed.createComponent(OrganizerThanks);
    fixture.componentRef.setInput('event', cena);
    await fixture.whenStable();
  });

  function page(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(thanksStyles)).toEqual([]);
  });

  it('shares the link to vote, with the words of any other share', () => {
    const share = fixture.debugElement.query(By.directive(ShareLinks))
      .componentInstance as ShareLinks;

    expect(share.title()).toBe('Cena de verano');
    expect(share.text()).toBe('¡Vota tus preferencias para "Cena de verano"!');
    expect(share.url()).toBe(`${location.origin}/vote/k3Jd9aB2cD4eF6gH8iJ0kL`);
  });

  it('takes the focus to its heading, without scrolling the page', () => {
    expect(document.activeElement).toBe(page().querySelector('h1'));
  });

  it('says where the vote can be changed', () => {
    expect(page().textContent).toContain('¿Quieres cambiar tu voto?');
    expect(page().textContent).toContain(
      'Puedes hacerlo desde la gestión del evento, en cualquier dispositivo.',
    );
  });
});
