import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PublicEvent } from '@qando/contracts/public-events';
import { Session } from '../../core/auth/session';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { MyVotes } from './my-votes';
import { VotePage } from './vote-page';
import pageStyles from './vote-page.scss' with { loader: 'text' };
import { installTestScreen } from '../../../test/media-queries';
import { TestTransition } from '../../../test/scrolling-page';

const cenaDeVerano: PublicEvent = {
  title: 'Cena de verano',
  organizerName: 'Pietro',
  note: null,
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

const rateLimited = { error: { code: 'RATE_LIMITED', message: 'Too many requests', details: [] } };

const cancelled = {
  error: {
    code: 'EVENT_CANCELLED',
    message: 'The event was cancelled',
    details: [],
    title: 'Cena de verano',
  },
};

describe('VotePage', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    installTestScreen();
    localStorage.clear();
    sessionStorage.clear();
    configure();
  });

  function configure({ animationsEnabled = false } = {}): void {
    TestBed.configureTestingModule({
      imports: [VotePage],
      providers: [
        provideI18n(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
      animationsEnabled,
    });
    httpTesting = TestBed.inject(HttpTestingController);
    TestBed.inject(Session);
    httpTesting.expectOne('/api/auth/session').flush(null);
  }

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  function render(eventId = 'k3Jd9'): ComponentFixture<VotePage> {
    const fixture = TestBed.createComponent(VotePage);
    fixture.componentRef.setInput('eventId', eventId);
    TestBed.tick();
    return fixture;
  }

  function text(fixture: ComponentFixture<VotePage>): string {
    return (fixture.nativeElement as HTMLElement).textContent.trim();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('reads the event of the participation link and shows its first step', async () => {
    const fixture = render('k3Jd9');

    httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
    await fixture.whenStable();

    expect(text(fixture)).toContain('Cena de verano');
    expect(text(fixture)).toContain('Escribe tu nombre para votar');
    expect((fixture.nativeElement as HTMLElement).querySelector('input')?.value).toBe('');
  });

  it('says it is loading while the event is on its way', () => {
    const fixture = render();

    expect(text(fixture)).toBe('Cargando…');

    httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
  });

  it('says to wait when the API limits the requests, counting the seconds on the retry', async () => {
    const fixture = render();
    httpTesting.expectOne('/api/public/events/k3Jd9').flush(rateLimited, {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'Retry-After': '42' },
    });
    await fixture.whenStable();

    expect(text(fixture)).toContain('Hay demasiadas visitas desde tu red en este momento.');
    const retry = (fixture.nativeElement as HTMLElement).querySelector('button');
    expect(retry?.textContent.trim()).toBe('Reintentar en 42 s');
    expect(retry?.disabled).toBe(true);
  });

  it('offers to try again when the event could not be read, and reads it again', async () => {
    const fixture = render();
    httpTesting
      .expectOne('/api/public/events/k3Jd9')
      .flush(null, { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(text(fixture)).toContain('No se ha podido cargar');
    const retry = (fixture.nativeElement as HTMLElement).querySelector('button');
    retry?.click();
    TestBed.tick();

    httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
    await fixture.whenStable();
    expect(text(fixture)).toContain('Cena de verano');
  });

  describe('once the event is read', () => {
    async function opened(event: PublicEvent = cenaDeVerano): Promise<ComponentFixture<VotePage>> {
      const fixture = render();
      httpTesting.expectOne('/api/public/events/k3Jd9').flush(event);
      await fixture.whenStable();
      return fixture;
    }

    function element(fixture: ComponentFixture<VotePage>): HTMLElement {
      return fixture.nativeElement as HTMLElement;
    }

    function button(fixture: ComponentFixture<VotePage>, name: RegExp): HTMLButtonElement {
      const found = Array.from(element(fixture).querySelectorAll('button')).find((candidate) =>
        name.test(candidate.getAttribute('aria-label') ?? candidate.textContent),
      );
      if (found === undefined) throw new Error(`No button named ${String(name)}`);
      return found;
    }

    async function chooseDays(fixture: ComponentFixture<VotePage>): Promise<void> {
      const field = element(fixture).querySelector('input');
      if (field !== null) {
        field.value = 'Luis';
        field.dispatchEvent(new Event('input'));
        await fixture.whenStable();
      }
      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();
    }

    it('shows step 1 in a card labelled "paso 1"', async () => {
      const fixture = await opened();

      expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 1');
    });

    it('goes to the days, every one available, when the voter wants to choose', async () => {
      const fixture = await opened();

      await chooseDays(fixture);

      expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 2');
      expect(button(fixture, /6 de julio/).getAttribute('aria-label')).toBe(
        'lunes, 6 de julio: Disponible',
      );
      expect(element(fixture).querySelector('button.tab')?.textContent.trim()).toBe('paso 1');
    });

    it('keeps the name and the answers when going back to step 1 and forward again', async () => {
      const fixture = await opened();
      await chooseDays(fixture);
      button(fixture, /6 de julio/).click();
      await fixture.whenStable();

      button(fixture, /Volver al paso 1/).click();
      await fixture.whenStable();
      expect(element(fixture).querySelector('input')?.value).toBe('Luis');

      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();
      expect(button(fixture, /6 de julio/).getAttribute('aria-label')).toBe(
        'lunes, 6 de julio: No puedo',
      );
    });

    it('goes back to step 1 from its tab', async () => {
      const fixture = await opened();
      await chooseDays(fixture);

      button(fixture, /^\s*paso 1\s*$/).click();
      await fixture.whenStable();

      expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 1');
    });

    describe('sending the vote', () => {
      const optionId = cenaDeVerano.options[0]?.id ?? '';
      const castUrl = '/api/public/events/k3Jd9/participations';

      beforeEach(() => {
        localStorage.clear();
      });

      async function openConfirmation(fixture: ComponentFixture<VotePage>): Promise<void> {
        await chooseDays(fixture);
        button(fixture, /Confirmar mis días/).click();
        await fixture.whenStable();
      }

      function bubble(fixture: ComponentFixture<VotePage>): string | undefined {
        return element(fixture).querySelector('.bubble')?.textContent.replace(/\s+/g, ' ').trim();
      }

      async function answer(
        fixture: ComponentFixture<VotePage>,
        status = 201,
      ): Promise<{ token: string; body: unknown }> {
        // The page reads the event's token before it sends.
        await new Promise((resolve) => setTimeout(resolve));
        const request = httpTesting.expectOne(castUrl);
        const sent = {
          token: request.request.headers.get('x-vote-token') ?? '',
          body: request.request.body as unknown,
        };
        if (status === 201) {
          request.flush(
            { participationId: '6f1c2a0e-0000-4000-8000-0000000000aa' },
            { status, statusText: 'Created' },
          );
        } else if (status === 429) {
          request.flush(rateLimited, {
            status,
            statusText: 'Too Many Requests',
            headers: { 'Retry-After': '42' },
          });
        } else {
          request.flush(null, { status, statusText: 'Error' });
        }
        // The answer settles the send's promise chain, which the fixture does not wait for.
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
        return sent;
      }

      it('asks for confirmation over the days when they are answered', async () => {
        const fixture = await opened();

        await openConfirmation(fixture);

        expect(bubble(fixture)).toContain('No has elegido ningún día preferido.');
        expect(bubble(fixture)).toContain('Podrás cambiarlo hasta el 1 de julio de 2026.');
        expect(element(fixture).querySelector('.card app-vote-confirm')).not.toBeNull();
      });

      it('puts the covered days out of reach while confirming, and back afterwards', async () => {
        const fixture = await opened();
        await chooseDays(fixture);
        // The keyboard, or a press in most browsers, leaves the focus on the check that opens the
        // confirmation.
        const done = button(fixture, /Confirmar mis días/);
        done.focus();
        done.click();
        await fixture.whenStable();
        const days = element(fixture).querySelector<HTMLElement>('app-vote-days');
        expect(days?.inert).toBe(true);

        button(fixture, /Volver atrás/).click();
        await fixture.whenStable();
        await Promise.resolve();

        expect(days?.inert).toBe(false);
        expect(document.activeElement).toBe(done);
      });

      it('goes back to the days, answers kept, from the confirmation', async () => {
        const fixture = await opened();
        await chooseDays(fixture);
        button(fixture, /6 de julio/).click();
        await fixture.whenStable();
        button(fixture, /Confirmar mis días/).click();
        await fixture.whenStable();

        button(fixture, /Volver atrás/).click();
        await fixture.whenStable();

        expect(element(fixture).querySelector('app-vote-confirm')).toBeNull();
        expect(button(fixture, /6 de julio/).getAttribute('aria-label')).toBe(
          'lunes, 6 de julio: No puedo',
        );
      });

      it('closes the confirmation when the voter goes back to step 1 by its tab', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);

        button(fixture, /^\s*paso 1\s*$/).click();
        await fixture.whenStable();
        button(fixture, /Quiero elegir/).click();
        await fixture.whenStable();

        expect(element(fixture).querySelector('app-vote-confirm')).toBeNull();
      });

      it('sends the name and the answers, then thanks the voter with the private link', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);

        button(fixture, /Confirmar mi voto/).click();
        const { token, body } = await answer(fixture);

        expect(body).toEqual({ name: 'Luis', votes: { [optionId]: 'available' } });
        expect(element(fixture).querySelector('h2')?.textContent.trim()).toBe('¡Hecho!');
        expect(element(fixture).querySelector('a')?.getAttribute('href')).toBe(
          `/vote/k3Jd9/my-vote#t=${token}`,
        );
        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
      });

      it('keeps the steps under the thanks until they have come, their heading taking the focus', async () => {
        // What leaves is held on the page by Angular's leave animations, off in tests by default.
        TestBed.resetTestingModule();
        configure({ animationsEnabled: true });
        const fade = new TestTransition('opacity');
        HTMLElement.prototype.animate = () => fade;
        try {
          const fixture = await opened();
          await chooseDays(fixture);
          button(fixture, /^\s*paso 1\s*$/).click();
          await fixture.whenStable();

          button(fixture, /Me adapto/).click();
          await answer(fixture);

          expect(element(fixture).querySelector<HTMLElement>('app-step-stack')?.inert).toBe(true);
          expect(document.activeElement).toBe(element(fixture).querySelector('app-vote-thanks h2'));

          fade.finish();
          await new Promise((resolve) => setTimeout(resolve));

          expect(element(fixture).querySelector('app-step-stack')).toBeNull();
          expect(element(fixture).querySelector('app-vote-thanks')).not.toBeNull();
        } finally {
          Reflect.deleteProperty(HTMLElement.prototype, 'animate');
        }
      });

      it('shows another event the route opens next, not the thanks of this one', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);
        button(fixture, /Confirmar mi voto/).click();
        await answer(fixture);

        fixture.componentRef.setInput('eventId', 'm8Qz2');
        TestBed.tick();
        httpTesting
          .expectOne('/api/public/events/m8Qz2')
          .flush({ ...cenaDeVerano, title: 'Pádel' });
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();

        expect(element(fixture).querySelector('app-vote-thanks')).toBeNull();
        expect(element(fixture).querySelector('app-step-stack')).not.toBeNull();
        expect(element(fixture).textContent).toContain('Pádel');
      });

      it('says inside the bubble when the vote could not be sent, and tries again with the same token', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);

        button(fixture, /Confirmar mi voto/).click();
        const first = await answer(fixture, 500);
        expect(bubble(fixture)).toContain('No se ha podido enviar tu voto. Inténtalo de nuevo.');

        button(fixture, /Confirmar mi voto/).click();
        await fixture.whenStable();
        expect(bubble(fixture)).not.toContain('No se ha podido enviar');
        const second = await answer(fixture);

        expect(second.token).toBe(first.token);
        expect(element(fixture).querySelector('h2')?.textContent.trim()).toBe('¡Hecho!');
      });

      it('cannot send twice, or go back to step 1, while the vote is on its way', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);

        button(fixture, /Confirmar mi voto/).click();
        await fixture.whenStable();
        button(fixture, /^\s*paso 1\s*$/).click();
        await fixture.whenStable();

        expect(button(fixture, /Confirmar mi voto/).disabled).toBe(true);
        expect(element(fixture).querySelector('app-vote-confirm')).not.toBeNull();
        await answer(fixture);
      });

      it('sends every option available at once, without confirmation, to fit in with the majority', async () => {
        const fixture = await opened();
        const field = element(fixture).querySelector('input');
        if (field) {
          field.value = '  Luis ';
          field.dispatchEvent(new Event('input'));
          await fixture.whenStable();
        }

        button(fixture, /Me adapto/).click();
        const { body } = await answer(fixture);

        expect(body).toEqual({ name: 'Luis', votes: { [optionId]: 'available' } });
        expect(element(fixture).querySelector('h2')?.textContent.trim()).toBe('¡Hecho!');
      });

      it('says under the step 1 choices when the quick vote could not be sent', async () => {
        const fixture = await opened({
          ...cenaDeVerano,
          voterIdentity: 'anonymous',
        });

        button(fixture, /Me adapto/).click();
        await answer(fixture, 0);

        expect(element(fixture).querySelector('.send-error')?.textContent.trim()).toBe(
          'No se ha podido enviar tu voto. Inténtalo de nuevo.',
        );
        expect(button(fixture, /Me adapto/).disabled).toBe(false);
      });

      it('tells another event the route opens next nothing of a send that failed for this one', async () => {
        const fixture = await opened({
          ...cenaDeVerano,
          voterIdentity: 'anonymous',
        });
        button(fixture, /Me adapto/).click();
        await answer(fixture, 0);

        fixture.componentRef.setInput('eventId', 'm8Qz2');
        TestBed.tick();
        httpTesting
          .expectOne('/api/public/events/m8Qz2')
          .flush({ ...cenaDeVerano, voterIdentity: 'anonymous', title: 'Pádel' });
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();

        expect(element(fixture).textContent).toContain('Pádel');
        expect(element(fixture).querySelector('.send-error')?.textContent.trim() ?? '').toBe('');
      });

      it('holds the step 1 choices while the API limits the requests, saying for how long', async () => {
        const fixture = await opened({
          ...cenaDeVerano,
          voterIdentity: 'anonymous',
        });

        button(fixture, /Me adapto/).click();
        await answer(fixture, 429);

        expect(
          element(fixture)
            .querySelector('.send-error [role="alert"]')
            ?.textContent.replace(/\s+/g, ' ')
            .trim(),
        ).toBe(
          'Hay demasiadas visitas desde tu red en este momento. Podrás enviar tu voto en 42 s.',
        );
        expect(button(fixture, /Me adapto/).disabled).toBe(true);
      });

      it('holds the quick vote too while a limit met by the confirmed vote lasts', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);
        button(fixture, /Confirmar mi voto/).click();
        await answer(fixture, 429);

        button(fixture, /^\s*paso 1\s*$/).click();
        await fixture.whenStable();

        expect(element(fixture).querySelector('.send-error')?.textContent).toContain(
          'Podrás enviar tu voto en 42 s.',
        );
        expect(button(fixture, /Me adapto/).disabled).toBe(true);
      });

      it('tells a failed send only where the vote was sent from', async () => {
        const fixture = await opened({
          ...cenaDeVerano,
          voterIdentity: 'anonymous',
        });
        button(fixture, /Me adapto/).click();
        await answer(fixture, 500);

        await openConfirmation(fixture);
        expect(bubble(fixture)).not.toContain('No se ha podido enviar');

        button(fixture, /Confirmar mi voto/).click();
        await answer(fixture, 500);
        button(fixture, /^\s*paso 1\s*$/).click();
        await fixture.whenStable();

        expect(element(fixture).querySelector('.send-error')?.textContent.trim()).toBe('');
      });

      it('tells a rate limit inside the bubble when the confirmed vote meets it', async () => {
        const fixture = await opened();
        await openConfirmation(fixture);

        button(fixture, /Confirmar mi voto/).click();
        await answer(fixture, 429);

        expect(bubble(fixture)).toContain('Podrás enviar tu voto en 42 s.');
        expect(button(fixture, /Confirmar mi voto/).disabled).toBe(true);
      });

      it('sends no name on an anonymous event', async () => {
        const fixture = await opened({
          ...cenaDeVerano,
          voterIdentity: 'anonymous',
        });

        button(fixture, /Me adapto/).click();
        const { body } = await answer(fixture);

        expect(body).toEqual({ votes: { [optionId]: 'available' } });
      });
    });

    describe('of an event with times', () => {
      const ids = {
        morning: '6f1c2a0e-0000-4000-8000-000000000011',
        evening: '6f1c2a0e-0000-4000-8000-000000000012',
        seventh: '6f1c2a0e-0000-4000-8000-000000000013',
        eighth: '6f1c2a0e-0000-4000-8000-000000000014',
      };
      const withTimes: PublicEvent = {
        ...cenaDeVerano,
        options: [
          {
            id: ids.morning,
            dates: { kind: 'single', date: '2026-07-06' },
            time: { kind: 'single', at: '09:00' },
          },
          {
            id: ids.evening,
            dates: { kind: 'single', date: '2026-07-06' },
            time: { kind: 'range', start: '18:00', end: '20:00' },
          },
          {
            id: ids.seventh,
            dates: { kind: 'single', date: '2026-07-07' },
            time: { kind: 'single', at: '10:00' },
          },
          // A whole day next to the times: the event still has times.
          { id: ids.eighth, dates: { kind: 'single', date: '2026-07-08' }, time: null },
        ],
      };

      async function press(fixture: ComponentFixture<VotePage>, name: RegExp): Promise<void> {
        button(fixture, name).click();
        await fixture.whenStable();
      }

      it('goes from the days to their times, the last step', async () => {
        const fixture = await opened(withTimes);
        await chooseDays(fixture);

        await press(fixture, /Elegir las horas/);

        expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 3');
        expect(button(fixture, /6 de julio, 9:00/).getAttribute('aria-label')).toBe(
          'lunes, 6 de julio, 9:00: Disponible',
        );
      });

      it('shows only the times of the days the voter can make', async () => {
        const fixture = await opened(withTimes);
        await chooseDays(fixture);
        await press(fixture, /6 de julio/);

        await press(fixture, /Elegir las horas/);

        expect(element(fixture).querySelectorAll('.block')).toHaveLength(2);
        expect(button(fixture, /7 de julio, 10:00/)).toBeDefined();
      });

      it('goes back to the days, answers kept, from the first page of times', async () => {
        const fixture = await opened(withTimes);
        await chooseDays(fixture);
        await press(fixture, /Elegir las horas/);
        await press(fixture, /10:00/);
        await press(fixture, /Volver al paso 2/);

        expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 2');
        expect(button(fixture, /7 de julio/).getAttribute('aria-label')).toBe(
          'martes, 7 de julio: No puedo',
        );
      });

      it('asks for confirmation over the times and sends every answer', async () => {
        const fixture = await opened(withTimes);
        await chooseDays(fixture);
        await press(fixture, /Elegir las horas/);
        button(fixture, /18:00–20:00/).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        await press(fixture, /9:00/);

        await press(fixture, /Confirmar mis horas/);
        expect(element(fixture).querySelector<HTMLElement>('app-vote-times')?.inert).toBe(true);
        button(fixture, /Confirmar mi voto/).click();
        await new Promise((resolve) => setTimeout(resolve));
        const request = httpTesting.expectOne('/api/public/events/k3Jd9/participations');

        expect(request.request.body).toEqual({
          name: 'Luis',
          votes: {
            [ids.eighth]: 'available',
            [ids.morning]: 'unavailable',
            [ids.evening]: 'preferred',
            [ids.seventh]: 'available',
          },
        });
        request.flush(
          { participationId: '6f1c2a0e-0000-4000-8000-0000000000aa' },
          { status: 201, statusText: 'Created' },
        );
      });

      it('asks for confirmation over the days when no day is possible', async () => {
        const fixture = await opened(withTimes);
        await chooseDays(fixture);
        await press(fixture, /6 de julio/);
        await press(fixture, /7 de julio/);
        await press(fixture, /8 de julio/);

        await press(fixture, /Confirmar mis días/);

        expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 2');
        expect(element(fixture).querySelector('.card app-vote-confirm')?.textContent).toContain(
          'No puedes ningún día.',
        );
      });
    });
  });

  describe('when this browser holds a vote of the event', () => {
    const token = 'gnBC8IUdhskzM84pbChyLw';
    const mine = '/api/public/events/k3Jd9/participations/mine';
    const optionId = cenaDeVerano.options[0]?.id ?? '';
    const luis = { name: 'Luis', votes: { [optionId]: 'unavailable' } } as const;

    function element(fixture: ComponentFixture<VotePage>): HTMLElement {
      return fixture.nativeElement as HTMLElement;
    }

    function button(fixture: ComponentFixture<VotePage>, name: RegExp): HTMLButtonElement {
      const found = Array.from(element(fixture).querySelectorAll('button')).find((candidate) =>
        name.test(candidate.getAttribute('aria-label') ?? candidate.textContent),
      );
      if (found === undefined) throw new Error(`No button named ${String(name)}`);
      return found;
    }

    async function opened(
      answerMine: (request: ReturnType<HttpTestingController['expectOne']>) => void,
    ): Promise<ComponentFixture<VotePage>> {
      const fixture = render();
      httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
      await new Promise((resolve) => setTimeout(resolve));
      answerMine(httpTesting.expectOne(mine));
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      return fixture;
    }

    it('says it is loading until the stored vote is read', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = render();
      httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();

      expect(text(fixture)).toBe('Cargando…');

      httpTesting.expectOne(mine).flush(luis);
    });

    it('starts from the stored name and answers, and says the voter voted before', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = await opened((request) => {
        expect(request.request.headers.get('x-vote-token')).toBe(token);
        request.flush(luis);
      });

      expect(element(fixture).querySelector('input')?.value).toBe('Luis');
      expect(element(fixture).querySelector('.notice')?.textContent).toContain('Ya has votado.');
      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();
      expect(button(fixture, /6 de julio/).getAttribute('aria-label')).toBe(
        'lunes, 6 de julio: No puedo',
      );
    });

    it('starts available on an option the stored vote does not answer', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = await opened((request) => {
        request.flush({ name: 'Luis', votes: {} });
      });

      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();

      expect(button(fixture, /6 de julio/).getAttribute('aria-label')).toBe(
        'lunes, 6 de julio: Disponible',
      );
    });

    it('replaces the vote and says it was updated when the voter confirms', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = await opened((request) => {
        request.flush(luis);
      });
      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();
      button(fixture, /6 de julio/).click();
      await fixture.whenStable();
      button(fixture, /Confirmar mis días/).click();
      await fixture.whenStable();

      button(fixture, /Confirmar mi voto/).click();
      await new Promise((resolve) => setTimeout(resolve));
      const edit = httpTesting.expectOne(mine);
      expect(edit.request.method).toBe('PUT');
      expect(edit.request.body).toEqual({ name: 'Luis', votes: { [optionId]: 'available' } });
      edit.flush(edit.request.body as object);
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();

      expect(element(fixture).querySelector('.registered')?.textContent.trim()).toBe(
        'Tu voto ha sido actualizado correctamente.',
      );
    });

    it('starts empty, without a notice, when its token holds no vote (its send failed)', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = await opened((request) => {
        request.flush(null, { status: 403, statusText: 'Forbidden' });
      });

      expect(element(fixture).querySelector('input')?.value).toBe('');
      expect(element(fixture).querySelector('.notice')).toBeNull();
    });

    it('warns when the private link it was opened from holds no vote of the event', async () => {
      TestBed.inject(MyVotes).claim('k3Jd9', token);
      const fixture = await opened((request) => {
        request.flush(null, { status: 403, statusText: 'Forbidden' });
      });

      expect(element(fixture).querySelector('.notice')?.textContent).toContain(
        'No encontramos ningún voto con este enlace.',
      );
      expect(element(fixture).querySelector('input')?.value).toBe('');
    });

    describe('from a private link whose vote could not be read', () => {
      const failed = { status: 500, statusText: 'Error' };

      async function unread(
        event: PublicEvent = cenaDeVerano,
      ): Promise<ComponentFixture<VotePage>> {
        TestBed.inject(MyVotes).claim('k3Jd9', token);
        const fixture = render();
        httpTesting.expectOne('/api/public/events/k3Jd9').flush(event);
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(null, failed);
        await fixture.whenStable();
        return fixture;
      }

      async function retried(
        fixture: ComponentFixture<VotePage>,
        answer: (event: TestRequest, vote: TestRequest) => void,
      ): Promise<void> {
        button(fixture, /Reintentar/).click();
        await new Promise((resolve) => setTimeout(resolve));
        answer(httpTesting.expectOne('/api/public/events/k3Jd9'), httpTesting.expectOne(mine));
        await fixture.whenStable();
      }

      it('shows no steps, only the error', async () => {
        const fixture = await unread();

        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
        expect(text(fixture)).toMatch(/^No se ha podido cargar\s*Reintentar$/);
      });

      it('shows its vote once it is read by trying again', async () => {
        const fixture = await unread();

        await retried(fixture, (event, vote) => {
          expect(vote.request.headers.get('x-vote-token')).toBe(token);
          event.flush(cenaDeVerano);
          vote.flush(luis);
        });

        expect(element(fixture).querySelector('input')?.value).toBe('Luis');
        expect(element(fixture).querySelector('.notice')?.textContent).toContain('Ya has votado.');
      });

      it('opens no steps before the event is read again too, which would undo what is marked', async () => {
        const fixture = await unread();
        button(fixture, /Reintentar/).click();
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(luis);
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();

        expect(element(fixture).querySelector('app-step-stack')).toBeNull();

        httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
        await fixture.whenStable();
        expect(element(fixture).querySelector('app-step-stack')).not.toBeNull();
      });

      it('waits for the vote to tell that voting has ended meanwhile', async () => {
        const fixture = await unread();
        button(fixture, /Reintentar/).click();
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting
          .expectOne('/api/public/events/k3Jd9')
          .flush({ ...cenaDeVerano, state: 'closed' });
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();

        expect(text(fixture)).toBe('Cargando…');

        httpTesting.expectOne(mine).flush(luis);
        await fixture.whenStable();
        expect(text(fixture)).toContain('Tu voto quedó registrado');
      });

      it('says that the event was cancelled meanwhile', async () => {
        const fixture = await unread();

        await retried(fixture, (event, vote) => {
          event.flush(cancelled, { status: 410, statusText: 'Gone' });
          vote.flush(null, failed);
        });

        expect(element(fixture).querySelector('app-vote-ended')).not.toBeNull();
      });

      it('counts the seconds to wait when the API limits the requests', async () => {
        TestBed.inject(MyVotes).claim('k3Jd9', token);
        const fixture = render();
        httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(rateLimited, {
          status: 429,
          statusText: 'Too Many Requests',
          headers: { 'Retry-After': '42' },
        });
        await fixture.whenStable();

        expect(button(fixture, /Reintentar/).textContent.trim()).toBe('Reintentar en 42 s');
      });

      it('asks for the vote no more once read, when only the event could not be', async () => {
        TestBed.inject(MyVotes).claim('k3Jd9', token);
        const fixture = render();
        httpTesting.expectOne('/api/public/events/k3Jd9').flush(null, failed);
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(luis);
        await fixture.whenStable();

        button(fixture, /Reintentar/).click();
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectNone(mine);
        httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
        await fixture.whenStable();

        expect(element(fixture).querySelector('input')?.value).toBe('Luis');
      });

      it('goes on loading until the event is read too', async () => {
        TestBed.inject(MyVotes).claim('k3Jd9', token);
        const fixture = render();
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(null, failed);
        await new Promise((resolve) => setTimeout(resolve));
        TestBed.tick();

        expect(text(fixture)).toBe('Cargando…');

        httpTesting.expectOne('/api/public/events/k3Jd9').flush(cenaDeVerano);
      });

      it('still tells that voting has ended', async () => {
        const fixture = await unread({ ...cenaDeVerano, state: 'closed' });

        expect(element(fixture).querySelector('app-vote-ended')).not.toBeNull();
      });
    });

    it("says the vote was updated when, behind a link copied in part, the voter types the browser's vote name", async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      TestBed.inject(MyVotes).claim('k3Jd9', 'gnBC8IU');
      const fixture = await opened((request) => {
        request.flush(luis);
      });
      const field = element(fixture).querySelector('input');
      if (field) {
        field.value = 'Luis';
        field.dispatchEvent(new Event('input'));
        await fixture.whenStable();
      }

      button(fixture, /Me adapto/).click();
      await new Promise((resolve) => setTimeout(resolve));
      const edit = httpTesting.expectOne(mine);
      expect(edit.request.method).toBe('PUT');
      edit.flush(edit.request.body as object);
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();

      expect(element(fixture).querySelector('.registered')?.textContent.trim()).toBe(
        'Tu voto ha sido actualizado correctamente.',
      );
    });
  });

  describe('when voting has ended', () => {
    const token = 'gnBC8IUdhskzM84pbChyLw';
    const eventUrl = '/api/public/events/k3Jd9';
    const castUrl = `${eventUrl}/participations`;
    const mine = `${castUrl}/mine`;
    const optionId = cenaDeVerano.options[0]?.id ?? '';
    const luis = { name: 'Luis', votes: { [optionId]: 'unavailable' } } as const;
    const closed = { error: { code: 'VOTING_CLOSED', message: 'Voting is closed', details: [] } };
    function element(fixture: ComponentFixture<VotePage>): HTMLElement {
      return fixture.nativeElement as HTMLElement;
    }

    function heading(fixture: ComponentFixture<VotePage>): string | undefined {
      return element(fixture).querySelector('h2')?.textContent.trim();
    }

    function button(fixture: ComponentFixture<VotePage>, name: RegExp): HTMLButtonElement {
      const found = Array.from(element(fixture).querySelectorAll('button')).find((candidate) =>
        name.test(candidate.getAttribute('aria-label') ?? candidate.textContent),
      );
      if (found === undefined) throw new Error(`No button named ${String(name)}`);
      return found;
    }

    async function settled(fixture: ComponentFixture<VotePage>): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    }

    async function answered(
      flush: (request: ReturnType<HttpTestingController['expectOne']>) => void,
    ): Promise<ComponentFixture<VotePage>> {
      const fixture = render();
      flush(httpTesting.expectOne(eventUrl));
      await settled(fixture);
      return fixture;
    }

    it.each([
      [404, { error: { code: 'NOT_FOUND', message: 'No event has this link', details: [] } }],
      [400, { error: { code: 'VALIDATION_FAILED', message: 'Malformed', details: [] } }],
    ])(
      'shows the page not found, with no retry, when no event has the link (%i)',
      async (status, body) => {
        const fixture = await answered((request) => {
          request.flush(body, { status, statusText: 'Error' });
        });

        expect(element(fixture).querySelector('h1')?.textContent.trim()).toBe(
          'Página no encontrada',
        );
        expect(element(fixture).querySelector('a')?.getAttribute('href')).toBe('/');
        expect(element(fixture).querySelector('button')).toBeNull();
      },
    );

    it('says the event was cancelled under the title it kept', async () => {
      const fixture = await answered((request) => {
        request.flush(cancelled, { status: 410, statusText: 'Gone' });
      });

      expect(element(fixture).querySelector('h1')?.textContent.trim()).toBe('Cena de verano');
      expect(heading(fixture)).toBe('Evento cancelado');
      expect(element(fixture).querySelector('button')).toBeNull();
    });

    it('says voting is closed, with no steps, once the deadline has passed', async () => {
      const fixture = await answered((request) => {
        request.flush({ ...cenaDeVerano, state: 'closed' });
      });

      expect(heading(fixture)).toBe('Votación cerrada');
      expect(text(fixture)).toContain('Pietro comunicará la fecha del evento.');
      expect(element(fixture).querySelector('app-step-stack')).toBeNull();
      expect(element(fixture).querySelector('.notice')).toBeNull();
    });

    it('says the organizer’s vote was registered though this browser holds none', async () => {
      const fixture = await answered((request) => {
        request.flush({ ...cenaDeVerano, state: 'closed' });
      });
      expect(text(fixture)).not.toContain('Tu voto quedó registrado.');

      fixture.componentRef.setInput('organizerVoted', true);
      await fixture.whenStable();

      expect(text(fixture)).toContain('Tu voto quedó registrado.');
    });

    it('says the vote this browser holds was registered when voting is closed', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', token);
      const fixture = render();
      httpTesting.expectOne(eventUrl).flush({ ...cenaDeVerano, state: 'closed' });
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
      expect(text(fixture)).toBe('Cargando…');

      httpTesting.expectOne(mine).flush(luis);
      await settled(fixture);

      expect(heading(fixture)).toBe('Votación cerrada');
      expect(element(fixture).querySelector('.notice')?.textContent.trim()).toBe(
        'Tu voto quedó registrado.',
      );
    });

    it('shows the confirmed date, with no steps, once the organizer chose it', async () => {
      const option = {
        id: optionId,
        dates: { kind: 'single', date: '2026-07-10' },
        time: { kind: 'range', start: '20:00', end: '22:00' },
      } as const;
      const fixture = await answered((request) => {
        request.flush({ ...cenaDeVerano, state: 'confirmed', confirmedOption: option });
      });

      expect(heading(fixture)).toBe('Fecha confirmada');
      expect(element(fixture).querySelector('.date')?.textContent.trim()).toBe(
        'viernes 10 de julio de 2026, 20:00 a 22:00',
      );
      expect(element(fixture).querySelector('app-step-stack')).toBeNull();
    });

    describe('while the page was open', () => {
      async function sendQuickVote(fixture: ComponentFixture<VotePage>): Promise<void> {
        const field = element(fixture).querySelector('input');
        if (field !== null) {
          field.value = 'Luis';
          field.dispatchEvent(new Event('input'));
          await fixture.whenStable();
        }
        button(fixture, /Me adapto/).click();
        await settled(fixture);
      }

      const closedNow = { ...cenaDeVerano, state: 'closed' } as const;
      const confirmedNow = {
        ...cenaDeVerano,
        state: 'confirmed',
        confirmedOption: {
          id: optionId,
          dates: { kind: 'single', date: '2026-07-06' },
          time: null,
        },
      } as const;

      async function refused(
        fixture: ComponentFixture<VotePage>,
        send: TestRequest,
        readAgain: PublicEvent = closedNow,
      ): Promise<void> {
        send.flush(closed, { status: 409, statusText: 'Conflict' });
        await settled(fixture);
        httpTesting.expectOne(eventUrl).flush(readAgain);
        await settled(fixture);
      }

      it('says the vote did not arrive in time when a new vote is refused', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        await refused(fixture, httpTesting.expectOne(castUrl));
        // The refused send's token is read again: it holds no vote.
        httpTesting
          .expectOne(mine)
          .flush(
            { error: { code: 'FORBIDDEN', message: 'no vote', details: [] } },
            { status: 403, statusText: 'Forbidden' },
          );
        await settled(fixture);

        expect(heading(fixture)).toBe('Votación cerrada');
        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toBe(
          'Tu voto no ha llegado a tiempo: la votación se cerró antes de enviarlo.',
        );
        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
      });

      it('says the vote sent before is kept when an edit is refused', async () => {
        localStorage.setItem('qando.voteToken.k3Jd9', token);
        const fixture = render();
        httpTesting.expectOne(eventUrl).flush(cenaDeVerano);
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(luis);
        await settled(fixture);
        await sendQuickVote(fixture);

        const edit = httpTesting.expectOne(mine);
        expect(edit.request.method).toBe('PUT');
        await refused(fixture, edit);

        // The page showed the stored vote: it is kept, with no need to read it again.
        httpTesting.expectNone(mine);
        expect(heading(fixture)).toBe('Votación cerrada');
        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toBe(
          'Tus cambios no han llegado a tiempo: se mantiene el voto que enviaste antes.',
        );
      });

      it('says the vote is kept when a send whose answer was lost stored it before the refusal', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        await refused(fixture, httpTesting.expectOne(castUrl));
        httpTesting.expectOne(mine).flush(luis);
        await settled(fixture);

        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toBe(
          'Tus cambios no han llegado a tiempo: se mantiene el voto que enviaste antes.',
        );
      });

      it('shows the closed card at once, before the vote is read again', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        await refused(fixture, httpTesting.expectOne(castUrl));

        expect(heading(fixture)).toBe('Votación cerrada');
        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
        expect(element(fixture).querySelector('.notice')).toBeNull();
        httpTesting.expectOne(mine).flush(luis);
        await settled(fixture);
        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toContain(
          'Tus cambios no han llegado a tiempo',
        );
      });

      it('says nothing of the vote when it cannot be read after the refusal', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        await refused(fixture, httpTesting.expectOne(castUrl));
        httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });
        await settled(fixture);

        expect(heading(fixture)).toBe('Votación cerrada');
        expect(element(fixture).querySelector('.notice')).toBeNull();
      });

      it('keeps the steps while the event is read again after the refusal', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        httpTesting.expectOne(castUrl).flush(closed, { status: 409, statusText: 'Conflict' });
        await settled(fixture);

        expect(element(fixture).querySelector('app-step-stack')).not.toBeNull();
        expect(heading(fixture)).toBeUndefined();
        httpTesting.expectOne(eventUrl).flush(closedNow);
        await settled(fixture);
        expect(heading(fixture)).toBe('Votación cerrada');
        httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });
      });

      it('shows the confirmed date when the organizer chose it before the vote arrived', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        await refused(fixture, httpTesting.expectOne(castUrl), confirmedNow);

        expect(heading(fixture)).toBe('Fecha confirmada');
        expect(element(fixture).querySelector('.date')?.textContent.trim()).toBe(
          'lunes 6 de julio de 2026',
        );
        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
        expect(element(fixture).querySelector('.notice')).toBeNull();
        httpTesting
          .expectOne(mine)
          .flush(
            { error: { code: 'FORBIDDEN', message: 'no vote', details: [] } },
            { status: 403, statusText: 'Forbidden' },
          );
        await settled(fixture);
        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toBe(
          'Tu voto no ha llegado a tiempo: la votación se cerró antes de enviarlo.',
        );
      });

      it('says the vote sent before is kept on the confirmed date when an edit is refused', async () => {
        localStorage.setItem('qando.voteToken.k3Jd9', token);
        const fixture = render();
        httpTesting.expectOne(eventUrl).flush(cenaDeVerano);
        await new Promise((resolve) => setTimeout(resolve));
        httpTesting.expectOne(mine).flush(luis);
        await settled(fixture);
        await sendQuickVote(fixture);

        await refused(fixture, httpTesting.expectOne(mine), confirmedNow);

        httpTesting.expectNone(mine);
        expect(heading(fixture)).toBe('Fecha confirmada');
        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toBe(
          'Tus cambios no han llegado a tiempo: se mantiene el voto que enviaste antes.',
        );
      });

      it('says voting is closed when the event cannot be read again', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        httpTesting.expectOne(castUrl).flush(closed, { status: 409, statusText: 'Conflict' });
        await settled(fixture);
        httpTesting.expectOne(eventUrl).flush(null, { status: 500, statusText: 'Error' });
        await settled(fixture);

        expect(heading(fixture)).toBe('Votación cerrada');
        httpTesting.expectOne(mine).flush(luis);
        await settled(fixture);
        expect(element(fixture).querySelector('.notice')?.textContent.trim()).toContain(
          'Tus cambios no han llegado a tiempo',
        );
      });

      it('shows another event the route opens next, not the refusal of this one', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);
        httpTesting.expectOne(castUrl).flush(cancelled, { status: 410, statusText: 'Gone' });
        await settled(fixture);
        expect(heading(fixture)).toBe('Evento cancelado');

        fixture.componentRef.setInput('eventId', 'm8Qz2');
        TestBed.tick();
        httpTesting
          .expectOne('/api/public/events/m8Qz2')
          .flush({ ...cenaDeVerano, title: 'Pádel' });
        await settled(fixture);

        expect(element(fixture).querySelector('app-step-stack')).not.toBeNull();
        expect(text(fixture)).toContain('Pádel');
      });

      it('says the event was cancelled when the vote is refused for it', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        httpTesting.expectOne(castUrl).flush(cancelled, { status: 410, statusText: 'Gone' });
        await settled(fixture);

        expect(heading(fixture)).toBe('Evento cancelado');
        expect(element(fixture).querySelector('h1')?.textContent.trim()).toBe('Cena de verano');
      });

      it('shows the page not found when the event is gone when the vote is sent', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        httpTesting
          .expectOne(castUrl)
          .flush(
            { error: { code: 'NOT_FOUND', message: 'No event has this link', details: [] } },
            { status: 404, statusText: 'Not Found' },
          );
        await settled(fixture);

        expect(element(fixture).querySelector('h1')?.textContent.trim()).toBe(
          'Página no encontrada',
        );
        expect(element(fixture).querySelector('app-step-stack')).toBeNull();
      });

      it('keeps the page and says the vote could not be sent on any other refusal', async () => {
        const fixture = await answered((request) => {
          request.flush(cenaDeVerano);
        });
        await sendQuickVote(fixture);

        httpTesting.expectOne(castUrl).flush(null, { status: 500, statusText: 'Error' });
        await settled(fixture);

        expect(element(fixture).querySelector('app-step-stack')).not.toBeNull();
        expect(text(fixture)).toContain('No se ha podido enviar tu voto.');
      });
    });
  });

  describe('when the organizer replaced the options while the page was open', () => {
    const eventUrl = '/api/public/events/k3Jd9';
    const castUrl = `${eventUrl}/participations`;
    const replaced: PublicEvent = {
      ...cenaDeVerano,
      options: [
        {
          id: '6f1c2a0e-0000-4000-8000-000000000021',
          dates: { kind: 'single', date: '2026-07-11' },
          time: null,
        },
        {
          id: '6f1c2a0e-0000-4000-8000-000000000022',
          dates: { kind: 'single', date: '2026-07-12' },
          time: null,
        },
      ],
    };
    const optionsChanged = {
      error: { code: 'OPTIONS_CHANGED', message: 'The options changed', details: [] },
    };
    const notice = 'Las opciones han cambiado: vuelve a marcar tus preferencias.';

    function element(fixture: ComponentFixture<VotePage>): HTMLElement {
      return fixture.nativeElement as HTMLElement;
    }

    function button(fixture: ComponentFixture<VotePage>, name: RegExp): HTMLButtonElement {
      const found = Array.from(element(fixture).querySelectorAll('button')).find((candidate) =>
        name.test(candidate.getAttribute('aria-label') ?? candidate.textContent),
      );
      if (found === undefined) throw new Error(`No button named ${String(name)}`);
      return found;
    }

    function dayLabels(fixture: ComponentFixture<VotePage>): string[] {
      return Array.from(element(fixture).querySelectorAll('button.day')).map(
        (day) => day.getAttribute('aria-label') ?? '',
      );
    }

    /** The send's failure is an alert too. */
    function shownNotice(fixture: ComponentFixture<VotePage>): string | undefined {
      return Array.from(element(fixture).querySelectorAll('[role="alert"]'))
        .map((alert) => alert.textContent.trim())
        .find((alert) => alert.startsWith('Las opciones'));
    }

    async function settled(fixture: ComponentFixture<VotePage>): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    }

    async function named(fixture: ComponentFixture<VotePage>): Promise<void> {
      const field = element(fixture).querySelector('input');
      if (field === null) throw new Error('No name field');
      field.value = 'Luis';
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    async function sentDays(): Promise<ComponentFixture<VotePage>> {
      const fixture = render();
      httpTesting.expectOne(eventUrl).flush(cenaDeVerano);
      await settled(fixture);
      await named(fixture);
      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();
      button(fixture, /6 de julio/).click();
      await fixture.whenStable();
      button(fixture, /Confirmar mis días/).click();
      await fixture.whenStable();
      button(fixture, /Confirmar mi voto/).click();
      await settled(fixture);
      return fixture;
    }

    async function refused(
      fixture: ComponentFixture<VotePage>,
      readAgain: (request: TestRequest) => void = (request) => {
        request.flush(replaced);
      },
    ): Promise<void> {
      httpTesting.expectOne(castUrl).flush(optionsChanged, { status: 409, statusText: 'Conflict' });
      await settled(fixture);
      readAgain(httpTesting.expectOne(eventUrl));
      await settled(fixture);
    }

    it('goes back to the days with the new options, every one available, and says why', async () => {
      const fixture = await sentDays();

      await refused(fixture);

      expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 2');
      expect(dayLabels(fixture)).toEqual([
        'sábado, 11 de julio: Disponible',
        'domingo, 12 de julio: Disponible',
      ]);
      expect(shownNotice(fixture)).toBe(notice);
      expect(element(fixture).querySelector('app-vote-confirm')).toBeNull();
      expect(element(fixture).querySelector('app-vote-ended')).toBeNull();
    });

    it('keeps the name the voter typed', async () => {
      const fixture = await sentDays();
      await refused(fixture);

      button(fixture, /^\s*paso 1\s*$/).click();
      await fixture.whenStable();

      expect(element(fixture).querySelector('input')?.value).toBe('Luis');
    });

    it('sends the answers to the new options, and the notice goes as they are sent', async () => {
      const fixture = await sentDays();
      await refused(fixture);

      button(fixture, /12 de julio/).click();
      await fixture.whenStable();
      button(fixture, /Confirmar mis días/).click();
      await fixture.whenStable();
      button(fixture, /Confirmar mi voto/).click();
      await settled(fixture);

      expect(shownNotice(fixture)).toBeUndefined();
      const send = httpTesting.expectOne(castUrl);
      const votes = {
        '6f1c2a0e-0000-4000-8000-000000000021': 'available',
        '6f1c2a0e-0000-4000-8000-000000000022': 'unavailable',
      };
      expect(send.request.body).toEqual({ name: 'Luis', votes });
      send.flush(
        { participationId: '6f1c2a0e-0000-4000-8000-0000000000aa' },
        { status: 201, statusText: 'Created' },
      );
      await settled(fixture);
      expect(element(fixture).textContent).toContain('¡Hecho!');
    });

    it('stays on step 1 with the notice after "Me adapto…", to send it again', async () => {
      const fixture = render();
      httpTesting.expectOne(eventUrl).flush(cenaDeVerano);
      await settled(fixture);
      await named(fixture);
      button(fixture, /Me adapto/).click();
      await settled(fixture);

      await refused(fixture);

      expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 1');
      expect(shownNotice(fixture)).toBe(notice);
      button(fixture, /Me adapto/).click();
      await settled(fixture);
      const send = httpTesting.expectOne(castUrl);
      expect(send.request.body).toEqual({
        name: 'Luis',
        votes: {
          '6f1c2a0e-0000-4000-8000-000000000021': 'available',
          '6f1c2a0e-0000-4000-8000-000000000022': 'available',
        },
      });
      send.flush(optionsChanged, { status: 409, statusText: 'Conflict' });
      await settled(fixture);
      httpTesting.expectOne(eventUrl).flush(replaced);
      await settled(fixture);
    });

    it('shows that voting closed when the event read again has closed', async () => {
      const fixture = await sentDays();

      await refused(fixture, (request) => {
        request.flush({ ...replaced, state: 'closed' });
      });

      expect(element(fixture).querySelector('app-vote-ended h2')?.textContent.trim()).toBe(
        'Votación cerrada',
      );
      expect(element(fixture).querySelector('app-step-stack')).toBeNull();
    });

    it('keeps the days and says the vote could not be sent when the event cannot be read again', async () => {
      const fixture = await sentDays();

      await refused(fixture, (request) => {
        request.flush(null, { status: 500, statusText: 'Error' });
      });

      expect(element(fixture).textContent).toContain('No se ha podido enviar tu voto.');
      expect(dayLabels(fixture)).toEqual(['lunes, 6 de julio: No puedo']);
      expect(shownNotice(fixture)).toBeUndefined();
    });

    it('leaves another event alone when the route moved to it before the event was read again', async () => {
      const fixture = await sentDays();
      httpTesting.expectOne(castUrl).flush(optionsChanged, { status: 409, statusText: 'Conflict' });
      await settled(fixture);
      const readAgain = httpTesting.expectOne(eventUrl);

      fixture.componentRef.setInput('eventId', 'other');
      TestBed.tick();
      httpTesting
        .expectOne('/api/public/events/other')
        .flush({ ...cenaDeVerano, title: 'Excursión' });
      await settled(fixture);
      readAgain.flush(replaced);
      await settled(fixture);

      expect(element(fixture).querySelector('h1')?.textContent).toContain('Excursión');
      expect(element(fixture).querySelector('.card')?.textContent).toContain('paso 1');
      expect(shownNotice(fixture)).toBeUndefined();
      await named(fixture);
      button(fixture, /Quiero elegir/).click();
      await fixture.whenStable();
      expect(dayLabels(fixture)).toEqual(['lunes, 6 de julio: Disponible']);
    });
  });
});
