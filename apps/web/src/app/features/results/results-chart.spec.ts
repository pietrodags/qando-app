import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { Option, ResultsOption } from '@qando/contracts';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { ResultsChart } from './results-chart';
import chartStyles from './results-chart.scss' with { loader: 'text' };

function day(date: string): Option {
  return {
    // One ID per date: "2026-07-10" is 6f1c2a0e-0000-4000-8000-000020260710.
    id: `6f1c2a0e-0000-4000-8000-0000${date.replaceAll('-', '')}`,
    dates: { kind: 'single', date },
    time: null,
  };
}

const names = { preferred: ['Luis'], available: ['Marta'], unavailable: ['Ana'] };
const july10: ResultsOption = {
  option: day('2026-07-10'),
  preferred: 1,
  available: 1,
  unavailable: 2,
  names,
};
const july6: ResultsOption = {
  option: day('2026-07-06'),
  preferred: 0,
  available: 2,
  unavailable: 0,
};

describe('ResultsChart', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ResultsChart], providers: [provideI18n()] });
  });

  async function render(
    winners: ResultsOption[],
    alternatives: ResultsOption[] = [],
  ): Promise<ComponentFixture<ResultsChart>> {
    const fixture = TestBed.createComponent(ResultsChart);
    fixture.componentRef.setInput('winners', winners);
    fixture.componentRef.setInput('alternatives', alternatives);
    fixture.componentRef.setInput('voters', 4);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<ResultsChart>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function textsOf(fixture: ComponentFixture<ResultsChart>, selector: string): string[] {
    return Array.from(element(fixture).querySelectorAll(selector), (found) =>
      found.textContent.replace(/\s+/g, ' ').trim(),
    );
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(chartStyles)).toEqual([]);
  });

  it('grows in an answer a bar shows for the first time, from nothing', () => {
    // Browsers start the segment at no width; jsdom has no @starting-style.
    expect(chartStyles).toMatch(
      /\.segment\.entering \{\s*@starting-style \{\s*flex-basis: 0;\s*\}\s*\}/,
    );
  });

  it('moves each answer to its new share of the bar smoothly as the results change', () => {
    // Browsers run the transition (the global rule cuts it for reduced motion); jsdom does not.
    expect(chartStyles).toMatch(
      /\.segment \{[^}]*transition: flex-basis var\(--q-results-bar-change\) var\(--q-ease-out\);/,
    );
  });

  it('shows the legend of the three answers', async () => {
    const fixture = await render([july10]);

    expect(textsOf(fixture, '.legend li')).toEqual(['Preferida', 'Disponible', 'No puede']);
  });

  it('draws one bar per winner, its answers counted and as wide as their share of voters', async () => {
    const fixture = await render([july10]);
    const segments = Array.from(element(fixture).querySelectorAll<HTMLElement>('.segment'));

    expect(textsOf(fixture, '.option-title')).toEqual(['Vie 10 Jul']);
    expect(segments.map((segment) => segment.className)).toEqual([
      'segment preferred',
      'segment available',
      'segment unavailable',
    ]);
    expect(segments.map((segment) => segment.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      '1 Preferida',
      '1 Disponible',
      '2 No puede',
    ]);
    expect(segments.map((segment) => segment.style.getPropertyValue('--share'))).toEqual([
      '0.25',
      '0.25',
      '0.5',
    ]);
  });

  it('leaves out an answer nobody gave', async () => {
    const fixture = await render([july6]);

    expect(textsOf(fixture, '.segment')).toEqual(['2 Disponible']);
  });

  it('offers the names of an option when the event is named', async () => {
    const fixture = await render([july10], [july6]);

    expect(element(fixture).querySelectorAll('app-name-list')).toHaveLength(1);
  });

  it('heads the alternatives apart, after the winners', async () => {
    const fixture = await render([july10], [july6]);

    expect(textsOf(fixture, '.option-title')).toEqual(['Vie 10 Jul', 'Lun 6 Jul']);
    expect(textsOf(fixture, '.alternatives-title')).toEqual(['Fecha alternativa:']);
  });

  it('says alternatives in the plural when there are several', async () => {
    const fixture = await render([july10], [july6, july6]);

    expect(textsOf(fixture, '.alternatives-title')).toEqual(['Fechas alternativas:']);
  });

  it('has no alternatives heading without alternatives', async () => {
    const fixture = await render([july10]);

    expect(element(fixture).querySelector('.alternatives-title')).toBeNull();
  });

  describe('as the results change on screen', () => {
    const listed = (date: string): ResultsOption => ({
      option: day(date),
      preferred: 1,
      available: 1,
      unavailable: 0,
      names: { preferred: ['Luis'], available: ['Marta'], unavailable: [] },
    });
    const [winner, first, second] = [
      listed('2026-07-10'),
      listed('2026-07-11'),
      listed('2026-07-06'),
    ];

    /** Opens the attendee list under the bar titled `title` ("Sáb 11 Jul"). */
    function openListOf(fixture: ComponentFixture<ResultsChart>, title: string): void {
      const option = Array.from(element(fixture).querySelectorAll('section.option')).find(
        (found) => found.querySelector('.option-title')?.textContent.trim() === title,
      );
      option?.querySelector<HTMLButtonElement>('app-name-list button')?.click();
      fixture.detectChanges();
    }

    /** The titles of the bars whose attendee list is open. */
    function openLists(fixture: ComponentFixture<ResultsChart>): string[] {
      return Array.from(element(fixture).querySelectorAll('section.option'))
        .filter((option) => option.querySelector('[aria-expanded="true"]') !== null)
        .map((option) => option.querySelector('.option-title')?.textContent.trim() ?? '');
    }

    async function change(
      fixture: ComponentFixture<ResultsChart>,
      winners: ResultsOption[],
      alternatives: ResultsOption[],
    ): Promise<void> {
      fixture.componentRef.setInput('winners', winners);
      fixture.componentRef.setInput('alternatives', alternatives);
      await fixture.whenStable();
    }

    /** The segments marked new, which grow in: their texts. */
    function entering(fixture: ComponentFixture<ResultsChart>): string[] {
      return textsOf(fixture, '.segment.entering');
    }

    it('marks no answer new as the chart is first drawn', async () => {
      const fixture = await render([winner], [first, second]);

      expect(entering(fixture)).toEqual([]);
    });

    it('marks new an answer a bar shows for the first time, at that change only', async () => {
      const fixture = await render([july6]);

      await change(fixture, [{ ...july6, preferred: 1 }], []);
      expect(entering(fixture)).toEqual(['1 Preferida']);

      await change(fixture, [{ ...july6, preferred: 2 }], []);
      expect(entering(fixture)).toEqual([]);
    });

    it('marks every answer of a date new as its bar comes in', async () => {
      const fixture = await render([winner], [first]);

      await change(fixture, [winner], [first, second]);

      expect(entering(fixture)).toEqual(['1 Preferida', '1 Disponible']);
    });

    it('marks nothing new in bars that only change places', async () => {
      const fixture = await render([winner], [first, second]);

      await change(fixture, [first], [winner, second]);

      expect(entering(fixture)).toEqual([]);
    });

    it('keeps an open list under its date when two alternatives swap places', async () => {
      const fixture = await render([winner], [first, second]);
      openListOf(fixture, 'Sáb 11 Jul');

      await change(fixture, [winner], [second, first]);

      expect(textsOf(fixture, '.option-title')).toEqual(['Vie 10 Jul', 'Lun 6 Jul', 'Sáb 11 Jul']);
      expect(openLists(fixture)).toEqual(['Sáb 11 Jul']);
    });

    it('keeps an open list under its date as it moves from the alternatives to the winners', async () => {
      const fixture = await render([winner], [first, second]);
      openListOf(fixture, 'Sáb 11 Jul');

      await change(fixture, [first], [winner, second]);

      expect(openLists(fixture)).toEqual(['Sáb 11 Jul']);
      expect(textsOf(fixture, '.alternatives-title')).toEqual(['Fechas alternativas:']);
    });
  });
});
