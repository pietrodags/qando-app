import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Toaster } from '../../shared/ui/toast';
import { provideI18n } from '../i18n/provide-i18n';
import { SignOut } from './sign-out';

@Component({ template: '' })
class Blank {}

let halfDone: boolean;
let signedOutPages: HalfDonePage[];

@Component({ template: '' })
class HalfDonePage {
  constructor() {
    TestBed.inject(SignOut).stayOn({
      halfDone: () => halfDone,
      signedOut: () => {
        signedOutPages.push(this);
      },
    });
  }
}

describe('SignOut', () => {
  beforeEach(async () => {
    halfDone = true;
    signedOutPages = [];
    TestBed.configureTestingModule({
      providers: [
        provideI18n(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: Blank }]),
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/vote/k3Jd9');
  });

  function answer(status = 200): void {
    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/sign-out')
      .flush({ signedOut: true }, { status, statusText: 'Answered' });
  }

  function page(): ComponentFixture<HalfDonePage> {
    return TestBed.createComponent(HalfDonePage);
  }

  function url(): string {
    return TestBed.inject(Router).url;
  }

  it.each([
    ['ends the session and says so', 200, true, 'Has cerrado sesión.'],
    [
      'says that the session could not be ended',
      500,
      false,
      'No se ha podido cerrar sesión. Inténtalo de nuevo.',
    ],
  ])('%s', async (_case, status, signedOut, said) => {
    const asking = TestBed.inject(SignOut).ask();
    answer(status);

    await expect(asking).resolves.toBe(signedOut);
    expect(TestBed.inject(Toaster).message()).toBe(said);
    expect(url()).toBe('/vote/k3Jd9');
  });

  it.each([200, 500])('is on its way until it is answered, with %s', async (status) => {
    const signingOut = TestBed.inject(SignOut);
    expect(signingOut.onItsWay()).toBe(false);

    const asking = signingOut.ask();
    expect(signingOut.onItsWay()).toBe(true);
    answer(status);
    await asking;

    expect(signingOut.onItsWay()).toBe(false);
  });

  it('is asked once, however many times it is pressed before the answer', async () => {
    page();
    const signingOut = TestBed.inject(SignOut);

    const asked = [signingOut.askFromMenu(), signingOut.ask(), signingOut.askFromMenu()];
    answer();
    await Promise.all(asked);

    await expect(asked[1]).resolves.toBe(true);
    expect(url()).toBe('/vote/k3Jd9');
    expect(signingOut.onItsWay()).toBe(false);
  });

  it('is asked again after one that failed', async () => {
    const signingOut = TestBed.inject(SignOut);
    const failing = signingOut.ask();
    answer(500);
    await failing;

    const again = signingOut.ask();
    answer();

    await expect(again).resolves.toBe(true);
  });

  describe('from the account menu', () => {
    async function fromMenu(status = 200, meanwhile: () => void = () => undefined): Promise<void> {
      const asking = TestBed.inject(SignOut).askFromMenu();
      meanwhile();
      answer(status);
      await asking;
    }

    it('goes to the home page from a page with nothing to go on with', async () => {
      await fromMenu();

      expect(url()).toBe('/');
      expect(TestBed.inject(Toaster).message()).toBe('Has cerrado sesión.');
    });

    it('stays where it is when the session could not be ended', async () => {
      page();

      await fromMenu(500);

      expect(url()).toBe('/vote/k3Jd9');
      expect(signedOutPages).toEqual([]);
    });

    it('stays on a page with something half done, which goes on from there', async () => {
      const { componentInstance } = page();

      await fromMenu();

      expect(url()).toBe('/vote/k3Jd9');
      expect(signedOutPages).toEqual([componentInstance]);
      expect(TestBed.inject(Toaster).message()).toBe('Has cerrado sesión.');
    });

    it('goes to the home page when nothing was half done as it was asked', async () => {
      halfDone = false;
      page();

      await fromMenu(200, () => {
        halfDone = true;
      });

      expect(url()).toBe('/');
      expect(signedOutPages).toEqual([]);
    });

    it.each([
      ['left before', (left: ComponentFixture<HalfDonePage>) => ({ before: left, during: null })],
      [
        'left meanwhile',
        (left: ComponentFixture<HalfDonePage>) => ({ before: null, during: left }),
      ],
    ])('goes to the home page from what came after a page %s', async (_case, when) => {
      const { before, during } = when(page());
      before?.destroy();

      await fromMenu(200, () => during?.destroy());

      expect(url()).toBe('/');
      expect(signedOutPages).toEqual([]);
    });

    it('stays on the page that took the place of another, which goes after it has come', async () => {
      const before = page();
      const { componentInstance } = page();
      before.destroy();

      await fromMenu();

      expect(signedOutPages).toEqual([componentInstance]);
    });
  });

  it('stays on the page around another, once the one inside has left', async () => {
    const around = page();
    page().destroy();

    const asked = TestBed.inject(SignOut).askFromMenu();
    answer();
    await asked;

    expect(signedOutPages).toEqual([around.componentInstance]);
    expect(url()).toBe('/vote/k3Jd9');
  });

  it('tells the page inside another, when both have something half done', async () => {
    page();
    const inside = page();

    const asked = TestBed.inject(SignOut).askFromMenu();
    answer();
    await asked;

    expect(signedOutPages).toEqual([inside.componentInstance]);
  });
});
