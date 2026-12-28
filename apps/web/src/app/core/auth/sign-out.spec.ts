import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Toaster } from '../../shared/ui/toast';
import { provideI18n } from '../i18n/provide-i18n';
import { SignOut } from './sign-out';

describe('SignOut', () => {
  it.each([
    ['ends the session and says so', 200, true, 'Has cerrado sesión.'],
    [
      'says that the session could not be ended',
      500,
      false,
      'No se ha podido cerrar sesión. Inténtalo de nuevo.',
    ],
  ])('%s', async (_case, status, signedOut, said) => {
    TestBed.configureTestingModule({
      providers: [provideI18n(), provideHttpClient(), provideHttpClientTesting()],
    });
    const asking = TestBed.inject(SignOut).ask();

    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/sign-out')
      .flush({ signedOut: true }, { status, statusText: 'Answered' });

    await expect(asking).resolves.toBe(signedOut);
    expect(TestBed.inject(Toaster).message()).toBe(said);
  });
});
