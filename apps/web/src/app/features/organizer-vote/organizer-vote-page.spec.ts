import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { ManagedEvent } from '@qando/contracts/management';
import { provideI18n } from '../../core/i18n/provide-i18n';
import { literalValues } from '../../../styles/token-usage';
import { installTestScreen } from '../../../test/media-queries';
import { backTrail } from '../../shared/ui/back-link';
import { OrganizerVotePage } from './organizer-vote-page';
import pageStyles from './organizer-vote-page.scss' with { loader: 'text' };

const MANAGED = '/api/events/k3Jd9';

@Component({ template: '' })
class ManageStub {
  readonly trail = backTrail();
}

const cena: ManagedEvent = {
  title: 'Cena de verano',
  timeZone: 'Europe/Madrid',
  deadline: '2026-07-01',
  state: 'open',
  options: [
    {
      id: '6f1c2a0e-0000-4000-8000-000000000001',
      dates: { kind: 'single', date: '2026-07-10' },
      time: null,
    },
  ],
  confirmedOption: null,
  voterIdentity: 'verified',
  voterList: null,
  voters: 0,
  organizerVote: null,
  recommendedOptionIds: [],
  participationId: 'k3Jd9',
  resultsId: 'Qw7p2aB2cD4eF6gH8iJ0kL',
  emails: [],
};

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('OrganizerVotePage', () => {
  let httpTesting: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    installTestScreen();
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'manage/:eventId', component: ManageStub },
            { path: 'manage/:eventId/vote', component: OrganizerVotePage },
            { path: '**', component: ManageStub },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create('/my-events');
    const { onward } = (harness.routeDebugElement?.componentInstance as ManageStub).trail();
    await TestBed.inject(Router).navigateByUrl('/manage/k3Jd9', { state: onward });
    await TestBed.inject(Router).navigateByUrl('/manage/k3Jd9/vote', {
      state: (harness.routeDebugElement?.componentInstance as ManageStub).trail().onward,
    });
    harness.detectChanges();
    httpTesting.match('/api/auth/session').forEach((asked) => {
      asked.flush(null);
    });
  });

  function page(): HTMLElement {
    return harness.fixture.nativeElement as HTMLElement;
  }

  async function answered(body: object, status = 200): Promise<void> {
    httpTesting.expectOne(MANAGED).flush(body, { status, statusText: 'Answered' });
    await stable();
  }

  async function stable(): Promise<void> {
    await settle();
    harness.detectChanges();
    await settle();
    harness.detectChanges();
  }

  function url(): string {
    return TestBed.inject(Router).url;
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(pageStyles)).toEqual([]);
  });

  it('shows the organizer’s vote of the event', async () => {
    expect(page().querySelector('app-loading-state')).not.toBeNull();
    await answered(cena);

    expect(page().querySelector('main h1')?.textContent).toBe('Cena de verano');
    expect(url()).toBe('/manage/k3Jd9/vote');
  });

  it('leads back to the management, which keeps its own way back', async () => {
    await answered(cena);

    page().querySelector<HTMLElement>('[aria-label="Volver a la gestión"]')?.click();
    await stable();

    expect(url()).toBe('/manage/k3Jd9');
    const management = harness.routeDebugElement?.componentInstance as ManageStub;
    expect(management.trail().back?.url).toBe('/my-events');
  });

  it.each([
    ['voting is closed', { ...cena, state: 'closed' }, 200],
    [
      'nobody is signed in',
      { error: { code: 'UNAUTHENTICATED', message: 'No.', details: [] } },
      401,
    ],
  ])('leads to the management when %s', async (_when, body, status) => {
    await answered(body, status);

    expect(url()).toBe('/manage/k3Jd9');
  });

  it('leaves the person where they went meanwhile', async () => {
    const read = httpTesting.expectOne(MANAGED);
    await TestBed.inject(Router).navigateByUrl('/my-events');

    if (!read.cancelled) read.flush({ ...cena, state: 'closed' });
    await stable();

    expect(url()).toBe('/my-events');
  });

  it('offers to try again when the event cannot be read', async () => {
    await answered({}, 500);
    [...page().querySelectorAll('button')]
      .find((one) => one.textContent.trim() === 'Reintentar')
      ?.click();
    harness.detectChanges();
    await answered(cena);

    expect(page().querySelector('app-organizer-vote')).not.toBeNull();
  });
});
