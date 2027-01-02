import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { PublicEvent } from '@qando/contracts/public-events';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { VoteIntro } from './vote-intro';
import introStyles from './vote-intro.scss' with { loader: 'text' };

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

describe('VoteIntro', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [VoteIntro], providers: [provideI18n()] });
  });

  async function render(event: PublicEvent): Promise<ComponentFixture<VoteIntro>> {
    const fixture = TestBed.createComponent(VoteIntro);
    fixture.componentRef.setInput('event', event);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<VoteIntro>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function text(fixture: ComponentFixture<VoteIntro>): string {
    return element(fixture).textContent.replace(/\s+/g, ' ').trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(introStyles)).toEqual([]);
  });

  it('shows the title as the page heading', async () => {
    const fixture = await render(cenaDeVerano);

    expect(element(fixture).querySelector('h1')?.textContent.trim()).toBe('Cena de verano');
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
});
