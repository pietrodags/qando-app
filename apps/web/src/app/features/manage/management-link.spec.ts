import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type CanActivateFn, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ManagementTokens } from '../../core/auth/management-tokens';
import { Session } from '../../core/auth/session';
import { openManagementLink } from './management-link';

const token = 'Zx81aB2cD4eF6gH8iJ0kLm';

@Component({ template: '' })
class Page {}

describe('openManagementLink', () => {
  let meanwhile: () => void;

  const opening: CanActivateFn = (route, state) => {
    const opened = openManagementLink(route, state);
    meanwhile();
    return opened;
  };

  beforeEach(() => {
    meanwhile = () => undefined;
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'manage/:eventId', component: Page, canActivate: [opening] }]),
      ],
    });
    TestBed.inject(Session);
    TestBed.inject(HttpTestingController).expectOne('/api/auth/session').flush(null);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('keeps its token, and opens the page without it', async () => {
    await RouterTestingHarness.create(`/manage/k3Jd9#t=${token}`);

    expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBe(token);
    expect(TestBed.inject(Router).url).toBe('/manage/k3Jd9');
    expect(TestBed.inject(Router).lastSuccessfulNavigation()?.extras.replaceUrl).toBe(true);
  });

  it('keeps its token before anything else is downloaded, for a sign-out in any tab to find it', async () => {
    const kept: (string | null)[] = [];
    meanwhile = () => {
      kept.push(TestBed.inject(ManagementTokens).of('k3Jd9'));
    };

    await RouterTestingHarness.create(`/manage/k3Jd9#t=${token}`);

    expect(kept[0]).toBe(token);
  });

  it('keeps no token when the person signs out while it opens', async () => {
    let signedOut = Promise.resolve();
    meanwhile = () => {
      meanwhile = () => undefined;
      signedOut = TestBed.inject(Session).signOut();
    };

    await RouterTestingHarness.create(`/manage/k3Jd9#t=${token}`);

    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/sign-out')
      .flush({ signedOut: true });
    await signedOut;
    expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/manage/k3Jd9');
  });
});
