import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { Option, Results, ResultsOption } from '@qando/contracts';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { backTrail } from '../../shared/ui/back-link';
import { ResultsPage } from './results-page';
import pageStyles from './results-page.scss' with { loader: 'text' };

function day(date: string, n = 1): Option {
  return {
    id: `6f1c2a0e-0000-4000-8000-00000000000${String(n)}`,
    dates: { kind: 'single', date },
    time: null,
  };
}

const july6 = day('2026-07-06', 1);
const july10 = day('2026-07-10', 2);
const july11 = day('2026-07-11', 3);

function counted(
  option: Option,
  [preferred, available, unavailable]: [number, number, number],
  names?: ResultsOption['names'],
): ResultsOption {
  return { option, preferred, available, unavailable, ...(names && { names }) };
}

const oneWinner: Results = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  final: false,
  outcome: 'one',
  voters: 3,
  attending: 3,
  notAttending: 0,
  winnersListed: true,
  winners: [
    counted(july10, [1, 2, 0], {
      preferred: ['Luis'],
      available: ['Álvaro', 'Marta'],
      unavailable: [],
    }),
  ],
  alternatives: [],
  confirmedOption: null,
};

describe('ResultsPage', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ResultsPage],
      providers: [
        provideI18n(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  function render(resultsId = 'Qw7p2'): ComponentFixture<ResultsPage> {
    const fixture = TestBed.createComponent(ResultsPage);
    fixture.componentRef.setInput('resultsId', resultsId);
    TestBed.tick();
    return fixture;
  }

  async function opened(results: Results): Promise<ComponentFixture<ResultsPage>> {
    const fixture = render();
    httpTesting.expectOne('/api/results/Qw7p2').flush(results);
    await fixture.whenStable();
    return fixture;
  }

  function element(fixture: ComponentFixture<ResultsPage>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function textOf(fixture: ComponentFixture<ResultsPage>, selector: string): string | undefined {
    return element(fixture).querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();
  }

  function textsOf(fixture: ComponentFixture<ResultsPage>, selector: string): string[] {
    return Array.from(element(fixture).querySelectorAll(selector), (found) =>
      found.textContent.replace(/\s+/g, ' ').trim(),
    );
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('says it is loading while the results are on their way', () => {
    const fixture = render();

    expect(textOf(fixture, 'main')).toBe('Cargando…');

    httpTesting.expectOne('/api/results/Qw7p2').flush(oneWinner);
  });

  it('says to wait when the API limits the requests, counting the seconds on the retry', async () => {
    const fixture = render();
    httpTesting
      .expectOne('/api/results/Qw7p2')
      .flush(
        { error: { code: 'RATE_LIMITED', message: 'Too many requests', details: [] } },
        { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '42' } },
      );
    await fixture.whenStable();

    expect(textOf(fixture, '[role="alert"]')).toBe(
      'Hay demasiadas visitas desde tu red en este momento.',
    );
    expect(textOf(fixture, 'button')).toBe('Reintentar en 42 s');
    expect(element(fixture).querySelector('button')?.disabled).toBe(true);
  });

  it('offers to try again when the results could not be read, and reads them again', async () => {
    const fixture = render();
    httpTesting
      .expectOne('/api/results/Qw7p2')
      .flush(null, { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(textOf(fixture, 'main')).toContain('No se ha podido cargar');
    element(fixture).querySelector('button')?.click();
    TestBed.tick();

    httpTesting.expectOne('/api/results/Qw7p2').flush(oneWinner);
    await fixture.whenStable();
    expect(textOf(fixture, 'h1')).toBe('Cena de verano');
  });

  it.each([
    [404, { error: { code: 'NOT_FOUND', message: 'No event', details: [] } }],
    [400, { error: { code: 'VALIDATION_FAILED', message: 'Bad link', details: [] } }],
    [403, { error: { code: 'FORBIDDEN', message: 'Not a results link', details: [] } }],
  ])('shows the page not found for a link that opens no results (%i)', async (status, body) => {
    const fixture = render();
    httpTesting.expectOne('/api/results/Qw7p2').flush(body, { status, statusText: 'Refused' });
    await fixture.whenStable();

    expect(element(fixture).querySelector('app-not-found-card')).not.toBeNull();
    expect(element(fixture).querySelector('app-error-state')).toBeNull();
  });

  it('says the event was cancelled, under its title', async () => {
    const fixture = render();
    httpTesting.expectOne('/api/results/Qw7p2').flush(
      {
        error: {
          code: 'EVENT_CANCELLED',
          message: 'Cancelled',
          title: 'Cena de verano',
          details: [],
        },
      },
      { status: 410, statusText: 'Gone' },
    );
    await fixture.whenStable();

    expect(textOf(fixture, 'h1')).toBe('Cena de verano');
    expect(textOf(fixture, 'h2')).toBe('Evento cancelado');
  });

  describe('with one winner', () => {
    it('shows the title, the sentence and the winning date', async () => {
      const fixture = await opened(oneWinner);

      expect(textOf(fixture, '.corner')).toBe('resultados');
      expect(textOf(fixture, 'h1')).toBe('Cena de verano');
      expect(textOf(fixture, '.sentence')).toBe('La fecha elegida es:');
      expect(textsOf(fixture, '.winning-dates li')).toEqual(['viernes 10 de julio']);
    });

    it('draws the connecting words of the date smaller', async () => {
      const fixture = await opened(oneWinner);

      expect(textsOf(fixture, '.winning-dates .minor')).toEqual(['de']);
    });

    it('says the dates of a winning range of days in the plural', async () => {
      const range: Option = {
        ...july6,
        dates: { kind: 'range', start: '2026-07-06', end: '2026-07-08' },
      };
      const fixture = await opened({
        ...oneWinner,
        winners: [counted(range, [0, 2, 0])],
      });

      expect(textOf(fixture, '.sentence')).toBe('Las fechas elegidas son:');
      expect(textsOf(fixture, '.winning-dates li')).toEqual([
        'del lunes 6 al miércoles 8 de julio',
      ]);
    });

    it('counts the voters and who can and cannot attend the winner', async () => {
      const fixture = await opened({ ...oneWinner, voters: 4, attending: 3, notAttending: 1 });

      expect(textsOf(fixture, '.counter')).toEqual(['4 Votantes', '3 Asisten', '1 No asisten']);
    });

    it("offers the winner's attendee list, closed", async () => {
      const fixture = await opened(oneWinner);
      const toggle = element(fixture).querySelector<HTMLButtonElement>('.winner-names button');

      expect(toggle?.textContent.trim()).toBe('Lista de asistentes');
      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    });
  });

  it.each([
    ['two', 'Hay un empate entre dos opciones:'],
    ['three', 'Hay un empate entre tres opciones:'],
  ] as const)(
    'lists every winner of a tie (%s) and points to their lists',
    async (outcome, sentence) => {
      const fixture = await opened({
        ...oneWinner,
        outcome,
        winners: [
          counted(july6, [1, 1, 0], { preferred: ['Luis'], available: ['Marta'], unavailable: [] }),
          counted(july10, [1, 1, 0], {
            preferred: ['Marta'],
            available: ['Luis'],
            unavailable: [],
          }),
        ],
      });

      expect(textOf(fixture, '.sentence')).toBe(sentence);
      expect(textsOf(fixture, '.winning-dates li')).toEqual([
        'lunes 6 de julio',
        'viernes 10 de julio',
      ]);
      expect(textOf(fixture, '.tie-hint')).toBe('Mira la lista de asistentes en los resultados');
      expect(element(fixture).querySelector('.winner-names')).toBeNull();
    },
  );

  it.each([
    ['several', '¡Vaya! Parece que no nos decidimos. Hay un empate entre varias opciones.'],
    ['all', '¡Vaya! Parece que no nos decidimos. Hay un empate entre todas las opciones.'],
  ] as const)('lists no winning dates when too many tie (%s)', async (outcome, sentence) => {
    const fixture = await opened({ ...oneWinner, outcome, winnersListed: false });

    expect(textOf(fixture, '.sentence')).toBe(sentence);
    expect(element(fixture).querySelector('.winning-dates')).toBeNull();
    expect(element(fixture).querySelector('.tie-hint')).toBeNull();
  });

  it('points to no lists when a tie is on an anonymous event', async () => {
    const fixture = await opened({
      ...oneWinner,
      outcome: 'two',
      winners: [counted(july6, [1, 1, 0]), counted(july10, [1, 1, 0])],
    });

    expect(textsOf(fixture, '.winning-dates li')).toHaveLength(2);
    expect(element(fixture).querySelector('.tie-hint')).toBeNull();
  });

  describe('the time zone', () => {
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const otherZone = browserZone === 'America/New_York' ? 'Asia/Tokyo' : 'America/New_York';
    const otherCity = otherZone === 'Asia/Tokyo' ? 'Tokyo' : 'New York';
    const july10At21: Option = { ...july10, time: { kind: 'single', at: '21:00' } };

    it("names the event's zone under winning dates with a time, read in another zone", async () => {
      const fixture = await opened({
        ...oneWinner,
        timeZone: otherZone,
        winners: [counted(july10At21, [1, 2, 0])],
      });

      expect(textOf(fixture, '.zone')).toBe(`Hora de ${otherCity}`);
    });

    it('names it for a confirmed date with a time when the winners are not listed', async () => {
      const fixture = await opened({
        ...oneWinner,
        timeZone: otherZone,
        outcome: 'several',
        winnersListed: false,
        confirmedOption: july10At21,
      });

      expect(textOf(fixture, '.zone')).toBe(`Hora de ${otherCity}`);
    });

    it("says nothing of the zone in the browser's own, or for whole days", async () => {
      const ownZone = await opened({
        ...oneWinner,
        timeZone: browserZone,
        winners: [counted(july10At21, [1, 2, 0])],
      });
      expect(element(ownZone).querySelector('.zone')).toBeNull();

      const wholeDays = await opened({ ...oneWinner, timeZone: otherZone });
      expect(element(wholeDays).querySelector('.zone')).toBeNull();
    });

    it('says nothing of the zone for the times of winners that are not listed', async () => {
      const fixture = await opened({
        ...oneWinner,
        timeZone: otherZone,
        outcome: 'several',
        winnersListed: false,
        winners: [counted(july10At21, [1, 2, 0]), counted(july6, [1, 2, 0])],
      });

      expect(element(fixture).querySelector('.zone')).toBeNull();
    });
  });

  it('shows no names at all on an anonymous event', async () => {
    const fixture = await opened({
      ...oneWinner,
      winners: [counted(july10, [1, 2, 0])],
      alternatives: [counted(july6, [0, 3, 0])],
    });

    expect(element(fixture).querySelector('app-name-list')).toBeNull();
    expect(element(fixture).querySelector('.tie-hint')).toBeNull();
  });

  it('says nobody has voted yet, with no chart', async () => {
    const fixture = await opened({
      ...oneWinner,
      outcome: 'no-votes',
      voters: 0,
      attending: 0,
      winnersListed: false,
      winners: [],
    });

    expect(textOf(fixture, '.sentence')).toBe('Aún no ha votado nadie.');
    expect(textsOf(fixture, '.counter')).toEqual(['0 Votantes', '0 Asisten', '0 No asisten']);
    expect(element(fixture).querySelector('app-results-chart')).toBeNull();
  });

  it('says nobody can attend any option, with no chart', async () => {
    const fixture = await opened({
      ...oneWinner,
      outcome: 'nobody-can-attend',
      attending: 0,
      notAttending: 3,
      winnersListed: false,
      winners: [],
    });

    expect(textOf(fixture, '.sentence')).toBe(
      'Nadie puede asistir en ninguna de las fechas propuestas.',
    );
    expect(element(fixture).querySelector('app-results-chart')).toBeNull();
  });

  it('calls the tally provisional while voting is open, final after', async () => {
    const open = await opened(oneWinner);
    expect(textOf(open, '.tally')).toBe('Este es el cómputo provisional de la votación:');

    open.destroy();
    const closed = await opened({ ...oneWinner, final: true });
    expect(textOf(closed, '.tally')).toBe('Este es el cómputo final de la votación:');
  });

  it('shows the confirmed date apart from the recommended option', async () => {
    const fixture = await opened({ ...oneWinner, final: true, confirmedOption: july11 });

    expect(textOf(fixture, '.confirmed')).toBe('Fecha confirmada: sábado 11 de julio');
    expect(textOf(fixture, '.sentence')).toBe('La fecha más votada es:');
    expect(textsOf(fixture, '.winning-dates li')).toEqual(['viernes 10 de julio']);
  });

  it('calls a winning range of days the most voted once a date is confirmed', async () => {
    const range: Option = {
      ...july6,
      dates: { kind: 'range', start: '2026-07-06', end: '2026-07-08' },
    };
    const fixture = await opened({
      ...oneWinner,
      final: true,
      confirmedOption: july11,
      winners: [counted(range, [0, 2, 0])],
    });

    expect(textOf(fixture, '.sentence')).toBe('Las fechas más votadas son:');
  });

  it('keeps the sentence of a tie once a date is confirmed', async () => {
    const fixture = await opened({
      ...oneWinner,
      outcome: 'two',
      confirmedOption: july11,
      winners: [counted(july6, [0, 1, 0]), counted(july10, [0, 1, 0])],
    });

    expect(textOf(fixture, '.sentence')).toBe('Hay un empate entre dos opciones:');
  });

  it('charts the winners and the alternatives', async () => {
    const fixture = await opened({ ...oneWinner, alternatives: [counted(july6, [0, 3, 0])] });

    expect(textsOf(fixture, 'app-results-chart .option-title')).toEqual([
      'Vie 10 Jul',
      'Lun 6 Jul',
    ]);
  });

  describe('shares the results link', () => {
    function shareLinks(fixture: ComponentFixture<ResultsPage>) {
      return element(fixture).querySelector('app-share-links');
    }

    it('with the decided date when there is one winner', async () => {
      const fixture = await opened(oneWinner);
      const whatsapp = shareLinks(fixture)?.querySelector<HTMLAnchorElement>('a[title="WhatsApp"]');

      expect(decodeURIComponent(whatsapp?.href ?? '')).toBe(
        `https://wa.me/?text=Ya tenemos fecha para Cena de verano: viernes 10 de julio\n\n${location.origin}/results/Qw7p2`,
      );
    });

    it('with the confirmed date once there is one', async () => {
      const fixture = await opened({ ...oneWinner, final: true, confirmedOption: july11 });
      const whatsapp = shareLinks(fixture)?.querySelector<HTMLAnchorElement>('a[title="WhatsApp"]');

      expect(decodeURIComponent(whatsapp?.href ?? '')).toContain(
        'Ya tenemos fecha para Cena de verano: sábado 11 de julio',
      );
    });

    it('inviting to see the results otherwise', async () => {
      const fixture = await opened({
        ...oneWinner,
        outcome: 'two',
        winners: [counted(july6, [0, 1, 0]), counted(july10, [0, 1, 0])],
      });
      const whatsapp = shareLinks(fixture)?.querySelector<HTMLAnchorElement>('a[title="WhatsApp"]');

      expect(decodeURIComponent(whatsapp?.href ?? '')).toContain(
        'Mira los resultados de la votación para Cena de verano\n\n',
      );
    });
  });

  describe('its way back', () => {
    /** The page the results may be opened from, with its way back. */
    @Component({ selector: 'app-around', template: '' })
    class Around {
      readonly trail = backTrail();
    }

    @Component({ imports: [ResultsPage], template: '<app-results-page resultsId="Qw7p2" />' })
    class ResultsRoute {}

    let harness: RouterTestingHarness;

    /** The results, opened from the event's management page or from somewhere else. */
    async function arrive(
      from: 'management' | 'elsewhere',
      answer: [body: object, init?: { status: number; statusText: string }] = [oneWinner],
    ): Promise<HTMLElement> {
      const router = TestBed.inject(Router);
      router.resetConfig([
        { path: 'manage/k3Jd9', component: Around },
        { path: 'results/Qw7p2', component: ResultsRoute },
        { path: '**', component: Around },
      ]);
      harness = await RouterTestingHarness.create(from === 'management' ? '/manage/k3Jd9' : '/');
      const opener = harness.routeDebugElement?.componentInstance as Around;
      await router.navigateByUrl(
        '/results/Qw7p2',
        from === 'management' ? { state: opener.trail().onward } : {},
      );
      TestBed.tick();
      httpTesting.expectOne('/api/results/Qw7p2').flush(...answer);
      await harness.fixture.whenStable();
      return harness.fixture.nativeElement as HTMLElement;
    }

    /** The event was cancelled since the management page was read. */
    const cancelled: [object, { status: number; statusText: string }] = [
      {
        error: {
          code: 'EVENT_CANCELLED',
          message: 'EVENT_CANCELLED',
          details: [],
          title: 'Cena de verano',
        },
      },
      { status: 410, statusText: 'Gone' },
    ];

    it('goes back to the management page when opened from it, the arrow beside the title', async () => {
      const page = await arrive('management');

      const arrow = page.querySelector('app-back-link a');
      expect(arrow?.getAttribute('href')).toBe('/manage/k3Jd9');
      expect(arrow?.getAttribute('aria-label')).toBe('Volver a la gestión');
      expect(page.querySelector('.heading > app-back-link + h1.title')).not.toBeNull();
    });

    it('goes back to the management page from the cancelled card too, beside its title', async () => {
      const page = await arrive('management', cancelled);

      const arrow = page.querySelector('app-vote-ended app-back-link a');
      expect(arrow?.getAttribute('href')).toBe('/manage/k3Jd9');
      expect(arrow?.getAttribute('aria-label')).toBe('Volver a la gestión');
      expect(page.querySelector('.top.with-back > app-back-link + h1.title')).not.toBeNull();
    });

    it('has no arrow on the cancelled card opened from its link', async () => {
      const page = await arrive('elsewhere', cancelled);

      expect(page.querySelector('app-vote-ended h1')?.textContent.trim()).toBe('Cena de verano');
      expect(page.querySelector('app-back-link')).toBeNull();
    });

    it('has no arrow when opened from its link, as a participant does', async () => {
      const page = await arrive('elsewhere');

      expect(page.querySelector('app-back-link')).toBeNull();
      expect(page.querySelector('.heading > h1.title')?.textContent.trim()).toBe('Cena de verano');
    });
  });

  describe('while it stays open', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    /** Lets 5 seconds go by, and answers the read again they bring with `results`. */
    async function readAgain(
      fixture: ComponentFixture<ResultsPage>,
      results: Results,
    ): Promise<void> {
      await vi.advanceTimersByTimeAsync(5_000);
      TestBed.tick();
      httpTesting.expectOne('/api/results/Qw7p2').flush(results);
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
    }

    /** What the page says to screen readers as its results change. */
    function said(fixture: ComponentFixture<ResultsPage>): string | undefined {
      return textOf(fixture, 'main > [aria-live="polite"]');
    }

    /** The open results page, as `opened` gives it, with fake timers running. */
    async function openedNow(results: Results): Promise<ComponentFixture<ResultsPage>> {
      const fixture = render();
      httpTesting.expectOne('/api/results/Qw7p2').flush(results);
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      return fixture;
    }

    it('reads the results again every 5 seconds, and shows a new vote', async () => {
      const fixture = await openedNow(oneWinner);

      await readAgain(fixture, { ...oneWinner, voters: 4, attending: 4 });

      expect(textsOf(fixture, '.counter')).toEqual(['4 Votantes', '4 Asisten', '0 No asisten']);
    });

    it('keeps the results on screen, with no loading sign, while a read again is on its way', async () => {
      const fixture = await openedNow(oneWinner);

      await vi.advanceTimersByTimeAsync(5_000);
      TestBed.tick();
      const request = httpTesting.expectOne('/api/results/Qw7p2');
      fixture.detectChanges();

      expect(element(fixture).querySelector('app-loading-state')).toBeNull();
      expect(textsOf(fixture, '.counter')).toEqual(['3 Votantes', '3 Asisten', '0 No asisten']);
      request.flush(oneWinner);
    });

    it('keeps an open attendee list open, with the new name in it', async () => {
      const fixture = await openedNow(oneWinner);
      element(fixture).querySelector<HTMLButtonElement>('.winner-names button')?.click();
      fixture.detectChanges();

      await readAgain(fixture, {
        ...oneWinner,
        voters: 4,
        attending: 4,
        winners: [
          counted(july10, [1, 3, 0], {
            preferred: ['Luis'],
            available: ['Álvaro', 'Marta', 'Teresa'],
            unavailable: [],
          }),
        ],
      });

      const toggle = element(fixture).querySelector('.winner-names button');
      expect(toggle?.getAttribute('aria-expanded')).toBe('true');
      expect(textOf(fixture, '.winner-names')).toContain('Teresa');
    });

    /** The button of the line under the counters, that pauses the updates or goes on. */
    function liveButton(fixture: ComponentFixture<ResultsPage>): HTMLButtonElement | null {
      return element(fixture).querySelector<HTMLButtonElement>('.counters + .live button');
    }

    it('says under the counters that it updates on its own, with a button to pause it', async () => {
      const fixture = await openedNow(oneWinner);

      expect(textOf(fixture, '.counters + .live')).toBe('Se actualiza sola · Pausar');
      expect(liveButton(fixture)?.getAttribute('aria-label')).toBe('Pausar la actualización');
    });

    it('paused, reads nothing more and says so; going on, reads at once', async () => {
      const fixture = await openedNow(oneWinner);

      liveButton(fixture)?.click();
      fixture.detectChanges();

      expect(textOf(fixture, '.live')).toBe('Actualización en pausa · Reanudar');
      expect(liveButton(fixture)?.getAttribute('aria-label')).toBe('Reanudar la actualización');
      await vi.advanceTimersByTimeAsync(20_000);
      TestBed.tick();
      httpTesting.expectNone('/api/results/Qw7p2');

      liveButton(fixture)?.click();
      TestBed.tick();
      httpTesting.expectOne('/api/results/Qw7p2').flush({ ...oneWinner, voters: 4, attending: 4 });
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();

      expect(textOf(fixture, '.live')).toBe('Se actualiza sola · Pausar');
      expect(textsOf(fixture, '.counter')[0]).toBe('4 Votantes');
    });

    it("closes the winner's open attendee list when another date wins", async () => {
      const fixture = await openedNow(oneWinner);
      element(fixture).querySelector<HTMLButtonElement>('.winner-names button')?.click();
      fixture.detectChanges();

      await readAgain(fixture, {
        ...oneWinner,
        winners: [
          counted(july11, [1, 2, 0], {
            preferred: ['Luis'],
            available: ['Álvaro', 'Marta'],
            unavailable: [],
          }),
        ],
      });

      const toggle = element(fixture).querySelector('.winner-names button');
      expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    });

    it('says nothing to screen readers as the results arrive, nor when they did not change', async () => {
      const fixture = await openedNow(oneWinner);

      expect(said(fixture)).toBe('');

      await readAgain(fixture, oneWinner);

      expect(said(fixture)).toBe('');
    });

    it('says nothing to screen readers when the results give way to the cancelled event', async () => {
      const fixture = await openedNow(oneWinner);

      await vi.advanceTimersByTimeAsync(5_000);
      TestBed.tick();
      httpTesting.expectOne('/api/results/Qw7p2').flush(
        {
          error: {
            code: 'EVENT_CANCELLED',
            message: 'The event was cancelled',
            details: [],
            title: 'Cena de verano',
          },
        },
        { status: 410, statusText: 'Gone' },
      );
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();

      expect(element(fixture).querySelector('app-vote-ended')).not.toBeNull();
      expect(said(fixture)).toBe('');
    });

    it('says "Resultados actualizados" to screen readers once for each change, anew', async () => {
      const fixture = await openedNow(oneWinner);

      await readAgain(fixture, { ...oneWinner, voters: 4, attending: 4 });
      const first = element(fixture).querySelector('main > [aria-live="polite"] > *');

      expect(said(fixture)).toBe('Resultados actualizados');

      await readAgain(fixture, { ...oneWinner, voters: 5, attending: 5 });
      const second = element(fixture).querySelector('main > [aria-live="polite"] > *');

      expect(said(fixture)).toBe('Resultados actualizados');
      // A new line in the region, so screen readers say it again.
      expect(second).not.toBe(first);
    });
  });
});
