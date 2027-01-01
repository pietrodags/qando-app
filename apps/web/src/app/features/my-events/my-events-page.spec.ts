import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MyEvent } from '@qando/contracts/management';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { backTrail } from '../../shared/ui/back-link';
import { WizardDrafts } from '../create/wizard-draft';
import { MyEventsPage } from './my-events-page';
import pageStyles from './my-events-page.scss' with { loader: 'text' };

@Component({ template: '' })
class Elsewhere {}

@Component({ template: '' })
class Management {
  readonly trail = backTrail();
}

function event(id: string, title: string, state: MyEvent['state'], deadline: string): MyEvent {
  return { id, title, state, deadline, voters: 0, createdAt: '2026-06-01T10:00:00.000Z' };
}

const excursion = event('ExcUrs10n', 'Excursión a la sierra', 'open', '2026-07-01');
const dinner = event('C3naVeran0', 'Cena de verano', 'closed', '2026-06-15');
const padel = event('PadelPart1', 'Partido de pádel', 'confirmed', '2026-06-10');

describe('MyEventsPage', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    // A tab whose wizard holds nothing half made, whatever the tests run before left (mutation
    // runs share the storage): the "+" opens the wizard with no question.
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [MyEventsPage],
      providers: [
        provideI18n(),
        provideRouter([
          { path: 'sign-in', component: Elsewhere },
          { path: 'manage/:eventId', component: Elsewhere },
          { path: '', component: Elsewhere },
          { path: 'new', component: Elsewhere },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // `Session` asks for the session once created, and the page creates it
    // (`signInAgainOnceEnded`).
    for (const request of httpTesting.match('/api/auth/session')) request.flush(null);
    httpTesting.verify();
    sessionStorage.clear();
  });

  function render(): ComponentFixture<MyEventsPage> {
    const fixture = TestBed.createComponent(MyEventsPage);
    TestBed.tick();
    return fixture;
  }

  async function listed(events: MyEvent[]): Promise<ComponentFixture<MyEventsPage>> {
    const fixture = render();
    httpTesting.expectOne('/api/me/events').flush(events);
    await fixture.whenStable();
    return fixture;
  }

  function rows(fixture: ComponentFixture<MyEventsPage>): HTMLAnchorElement[] {
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('li a')];
  }

  function text(element: Element | null | undefined): string {
    return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  it('takes every value of its styles from the design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('says it is loading while the list is on its way', () => {
    const fixture = render();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('app-loading-state')).not.toBeNull();
    expect(page.querySelector('li')).toBeNull();
    httpTesting.expectOne('/api/me/events').flush([]);
  });

  it('heads the card with "Mis eventos"', async () => {
    const fixture = await listed([excursion]);
    const heading = (fixture.nativeElement as HTMLElement).querySelector('h1');
    expect(text(heading)).toBe('Mis eventos');
  });

  it('lists the events in the order the API gives them, each opening its management page', async () => {
    const fixture = await listed([excursion, dinner, padel]);
    expect(rows(fixture).map((row) => row.getAttribute('href'))).toEqual([
      '/manage/ExcUrs10n',
      '/manage/C3naVeran0',
      '/manage/PadelPart1',
    ]);
    expect(rows(fixture).map((row) => text(row.querySelector('.title')))).toEqual([
      'Excursión a la sierra',
      'Cena de verano',
      'Partido de pádel',
    ]);
  });

  it('opens the management page of the row pressed', async () => {
    const fixture = await listed([excursion, dinner]);
    rows(fixture)[1]?.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/manage/C3naVeran0');
  });

  it('opens the management page with the way back to the list', async () => {
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: 'my-events', component: MyEventsPage },
      { path: 'manage/:eventId', component: Management },
    ]);
    const harness = await RouterTestingHarness.create('/my-events');
    httpTesting.expectOne('/api/me/events').flush([excursion, dinner]);
    await harness.fixture.whenStable();

    (harness.fixture.nativeElement as HTMLElement)
      .querySelectorAll<HTMLAnchorElement>('li a')[1]
      ?.click();
    await harness.fixture.whenStable();

    expect(router.url).toBe('/manage/C3naVeran0');
    const management = harness.routeDebugElement?.componentInstance as Management;
    expect(management.trail().back?.url).toBe('/my-events');
  });

  it('marks the line whose bold date reads in the text colour', async () => {
    const fixture = await listed([excursion]);
    const date = rows(fixture)[0]?.querySelector('.state strong');
    expect(date?.closest('[data-strong-text]')).not.toBeNull();
  });

  it('gives an open event its deadline, in bold, and no lock', async () => {
    const fixture = await listed([excursion]);
    const line = rows(fixture)[0]?.querySelector('.state');
    expect(text(line)).toBe('Votación abierta hasta el 1 de julio de 2026');
    expect(text(line?.querySelector('strong'))).toBe('1 de julio de 2026');
    expect(line?.querySelector('svg')).toBeNull();
  });

  it('gives a closed event the lock and the day voting closed, in bold', async () => {
    const fixture = await listed([dinner]);
    const line = rows(fixture)[0]?.querySelector('.state');
    expect(text(line)).toBe('Votación cerrada el 15 de junio de 2026');
    expect(text(line?.querySelector('strong'))).toBe('15 de junio de 2026');
    expect(line?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('gives a confirmed event the lock and "Fecha confirmada", without a date', async () => {
    const fixture = await listed([padel]);
    const line = rows(fixture)[0]?.querySelector('.state');
    expect(text(line)).toBe('Fecha confirmada');
    expect(line?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps a title as typed, never as markup', async () => {
    const fixture = await listed([event('X1', '<b>Cena</b>', 'open', '2026-07-01')]);
    const title = rows(fixture)[0]?.querySelector('.title');
    expect(title?.textContent).toBe('<b>Cena</b>');
    expect(title?.querySelector('b')).toBeNull();
  });

  function plus(fixture: ComponentFixture<MyEventsPage>): Element | null {
    const last = (fixture.nativeElement as HTMLElement).querySelector('section')?.lastElementChild;
    return last?.tagName === 'APP-NEW-EVENT-BUTTON' ? last : null;
  }

  function createLink(fixture: ComponentFixture<MyEventsPage>): HTMLButtonElement | null {
    const button = plus(fixture)?.firstElementChild;
    return button instanceof HTMLButtonElement ? button : null;
  }

  it('ends the card, under the list, with a round "+" leading to the wizard', async () => {
    const fixture = await listed([excursion, dinner]);
    expect(plus(fixture)?.previousElementSibling?.tagName).toBe('UL');
    expect(plus(fixture)?.classList).toContain('create');
    const create = createLink(fixture);
    expect(create?.getAttribute('aria-label')).toBe('Crear un evento');
    expect(text(create)).toBe('');
    expect(create?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('opens the wizard from the "+"', async () => {
    const fixture = await listed([excursion]);
    createLink(fixture)?.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/new');
  });

  it('says there are no events yet, the same "+" under it', async () => {
    const fixture = await listed([]);
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('ul')).toBeNull();
    expect(text(plus(fixture)?.previousElementSibling)).toBe('Aún no has creado ningún evento.');
    const create = createLink(fixture);
    expect(create?.getAttribute('aria-label')).toBe('Crear un evento');
    expect(text(create)).toBe('');
    expect(page.querySelectorAll('a, button')).toHaveLength(1);
  });

  it('offers to try again when the list could not be loaded, and asks again', async () => {
    const fixture = render();
    httpTesting
      .expectOne('/api/me/events')
      .flush(null, { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(text(page.querySelector('[role="alert"]'))).toBe('No se ha podido cargar');
    page.querySelector<HTMLButtonElement>('app-error-state button')?.click();
    TestBed.tick();
    httpTesting.expectOne('/api/me/events').flush([excursion]);
    await fixture.whenStable();
    expect(rows(fixture)).toHaveLength(1);
  });

  describe('when an event is created once its wizard was left', () => {
    async function answered(fixture: ComponentFixture<MyEventsPage>): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    }

    it('reads the list again, the one before staying meanwhile', async () => {
      const fixture = await listed([excursion]);

      TestBed.inject(WizardDrafts).created('key-of-cena');
      TestBed.tick();
      const again = httpTesting.expectOne('/api/me/events');
      expect(rows(fixture)).toHaveLength(1);
      again.flush([dinner, excursion]);

      await vi.waitFor(() => {
        expect(rows(fixture)).toHaveLength(2);
      });
    });

    it('shows that reading, not the first, still on its way, which may be of before', async () => {
      const fixture = render();
      const first = httpTesting.expectOne('/api/me/events');
      TestBed.inject(WizardDrafts).created('key-of-cena');
      TestBed.tick();

      httpTesting.expectOne(({ url }) => url === '/api/me/events').flush([dinner, excursion]);

      await vi.waitFor(() => {
        expect(rows(fixture)).toHaveLength(2);
      });
      expect(first.cancelled).toBe(true);
    });

    it('stays as it is when that reading fails', async () => {
      const fixture = await listed([excursion]);

      TestBed.inject(WizardDrafts).created('key-of-cena');
      TestBed.tick();
      httpTesting.expectOne('/api/me/events').error(new ProgressEvent('error'));
      await answered(fixture);

      expect(rows(fixture)).toHaveLength(1);
      expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
    });

    it('shows the last of two readings, whichever arrives last', async () => {
      const fixture = await listed([]);
      TestBed.inject(WizardDrafts).created('key-of-cena');
      TestBed.tick();
      const before = httpTesting.expectOne('/api/me/events');
      TestBed.inject(WizardDrafts).created('key-of-cena');
      TestBed.tick();
      const [last] = httpTesting.match('/api/me/events');

      last?.flush([dinner, excursion]);
      await answered(fixture);
      before.flush([excursion]);
      await answered(fixture);

      expect(rows(fixture)).toHaveLength(2);
    });

    it('reads it once for the events created before it opened', async () => {
      TestBed.inject(WizardDrafts).created('key-of-cena');

      await listed([dinner]);

      httpTesting.expectNone('/api/me/events');
    });
  });

  it('sends to the sign-in page, back to "Mis eventos" afterwards, when the session has ended', async () => {
    const fixture = render();
    httpTesting
      .expectOne('/api/me/events')
      .flush(
        { error: { code: 'UNAUTHENTICATED', message: 'No session', details: [] } },
        { status: 401, statusText: 'Unauthorized' },
      );
    await fixture.whenStable();
    const router = TestBed.inject(Router);
    // Asked again, the API says nobody is signed in; only then does the page leave.
    expect(router.url).toBe('/');
    await vi.waitFor(() => {
      for (const request of httpTesting.match('/api/auth/session')) request.flush(null);
      expect(router.url).toBe('/sign-in?returnTo=%2Fmy-events');
    });
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).toBeNull();
  });

  it('stays where the user went if they left before the session answered', async () => {
    const fixture = render();
    httpTesting
      .expectOne('/api/me/events')
      .flush(
        { error: { code: 'UNAUTHENTICATED', message: 'No session', details: [] } },
        { status: 401, statusText: 'Unauthorized' },
      );
    await fixture.whenStable();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    fixture.destroy();
    for (const request of httpTesting.match('/api/auth/session')) request.flush(null);
    await new Promise((resolve) => setTimeout(resolve));
    expect(router.url).toBe('/');
  });

  describe('with more events than the card shows at once', () => {
    function layOut(list: HTMLElement, total: number, shown: number, top: number): void {
      Object.defineProperty(list, 'scrollHeight', { configurable: true, value: total });
      Object.defineProperty(list, 'clientHeight', { configurable: true, value: shown });
      list.scrollTop = top;
      list.dispatchEvent(new Event('scroll'));
    }

    async function list(): Promise<[ComponentFixture<MyEventsPage>, HTMLElement]> {
      const fixture = await listed([excursion, dinner, padel]);
      const ul = (fixture.nativeElement as HTMLElement).querySelector('ul');
      if (!ul) throw new Error('No list');
      return [fixture, ul];
    }

    it('fades the list out at its foot while rows wait below', async () => {
      const [fixture, ul] = await list();
      layOut(ul, 900, 600, 0);
      fixture.detectChanges();
      expect(ul.classList).toContain('more-below');
    });

    it('lets the fade go once scrolled to the end', async () => {
      const [fixture, ul] = await list();
      layOut(ul, 900, 600, 0);
      fixture.detectChanges();
      layOut(ul, 900, 600, 300);
      fixture.detectChanges();
      expect(ul.classList).not.toContain('more-below');
    });

    it('still fades one pixel short of the end, and not at a fraction of a pixel', async () => {
      const [fixture, ul] = await list();
      layOut(ul, 900, 600, 299);
      fixture.detectChanges();
      expect(ul.classList).toContain('more-below');
      layOut(ul, 900, 600, 299.5);
      fixture.detectChanges();
      expect(ul.classList).not.toContain('more-below');
    });

    it('measures the list again when the window is resized', async () => {
      const [fixture, ul] = await list();
      layOut(ul, 900, 600, 0);
      fixture.detectChanges();
      // A taller window: the whole list fits, with nothing left to scroll.
      Object.defineProperty(ul, 'clientHeight', { configurable: true, value: 900 });
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(ul.classList).not.toContain('more-below');
    });

    it('never fades a list that fits', async () => {
      const [fixture, ul] = await list();
      layOut(ul, 600, 600, 0);
      fixture.detectChanges();
      expect(ul.classList).not.toContain('more-below');
    });
  });
});
