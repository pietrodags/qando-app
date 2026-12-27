import { signedInMark } from '@qando/contracts';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastSignOut, rememberSignOut } from './last-sign-out';
import { ManagementTokens } from './management-tokens';
import { Session } from './session';

const ana = { name: 'Ana', email: 'ana@example.com' };
const luis = { name: 'Luis', email: 'luis@example.com' };
const sessionUrl = '/api/auth/session';
const signOutUrl = '/api/auth/sign-out';
const deletionUrl = '/api/me/deletion';
const deletionCodeUrl = '/api/me/deletion-code';
const nameUrl = '/api/me';

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

function signedOut(request: TestRequest): void {
  request.flush(
    { error: { code: 'UNAUTHENTICATED', message: 'No session', details: [] } },
    { status: 401, statusText: 'Unauthorized' },
  );
}

describe('Session', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  async function sessionAnswered(answer: typeof ana | null): Promise<Session> {
    const session = TestBed.inject(Session);
    httpTesting.expectOne(sessionUrl).flush(answer);
    await settle();
    return session;
  }

  describe('account', () => {
    it('is not known until the API answers, then it is the account signed in', async () => {
      const session = TestBed.inject(Session);
      expect(session.account()).toBeUndefined();

      const request = httpTesting.expectOne(sessionUrl);
      expect(request.request.method).toBe('GET');
      request.flush(ana);
      await settle();

      expect(session.account()).toEqual(ana);
    });

    it('is null in a browser without a session', async () => {
      const session = await sessionAnswered(null);

      expect(session.account()).toBeNull();
    });

    it('is null when the API cannot be asked', async () => {
      const session = TestBed.inject(Session);
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      expect(session.account()).toBeNull();
    });
  });

  describe('answered', () => {
    it('is false until the API first answers, then true, also without a session', async () => {
      const session = TestBed.inject(Session);
      expect(session.answered()).toBe(false);

      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();

      expect(session.answered()).toBe(true);
    });

    it('is false while the last question got no answer, and true once one is answered', async () => {
      const session = TestBed.inject(Session);
      httpTesting.expectOne(sessionUrl).flush('down', { status: 500, statusText: 'Server Error' });
      await settle();
      expect(session.answered()).toBe(false);

      void session.refresh();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await settle();

      expect(session.answered()).toBe(true);
    });

    it('is false again when a question after an answer gets none', async () => {
      const session = await sessionAnswered(ana);

      void session.refresh();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      expect(session.answered()).toBe(false);
    });

    it('is true once signed out, whatever the question before got', async () => {
      const session = TestBed.inject(Session);
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      const signedOut = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await signedOut;

      expect(session.answered()).toBe(true);
    });
  });

  describe('signedIn', () => {
    it('takes ten seconds without an answer as none, and asks again', async () => {
      vi.useFakeTimers();
      try {
        const session = TestBed.inject(Session);
        const hanging = httpTesting.expectOne(sessionUrl);
        await vi.advanceTimersByTimeAsync(9_999);
        expect(session.account()).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1);
        expect(hanging.cancelled).toBe(true);
        expect(session.account()).toBeNull();
        expect(session.answered()).toBe(false);

        const signedIn = session.signedIn();
        await vi.advanceTimersByTimeAsync(0);
        httpTesting.expectOne(sessionUrl).flush(ana);
        await expect(signedIn).resolves.toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('waits for the API’s answer', async () => {
      const session = TestBed.inject(Session);
      let answered: boolean | undefined;
      void session.signedIn().then((signedIn) => (answered = signedIn));
      await settle();
      expect(answered).toBeUndefined();

      httpTesting.expectOne(sessionUrl).flush(ana);
      await settle();

      expect(answered).toBe(true);
    });

    it('is false without a session, asking the API once', async () => {
      const session = await sessionAnswered(null);

      await expect(session.signedIn()).resolves.toBe(false);
    });

    it('asks again when the last question got no answer', async () => {
      const session = TestBed.inject(Session);
      httpTesting.expectOne(sessionUrl).flush('down', { status: 500, statusText: 'Server Error' });
      await settle();

      const signedIn = session.signedIn();
      await settle();
      httpTesting.expectOne(sessionUrl).flush(ana);

      await expect(signedIn).resolves.toBe(true);
      expect(session.account()).toEqual(ana);
      // Answered now: nothing more is asked.
      await expect(session.signedIn()).resolves.toBe(true);
    });

    it('is false when the API still cannot be asked', async () => {
      const session = TestBed.inject(Session);
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      const signedIn = session.signedIn();
      await settle();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));

      await expect(signedIn).resolves.toBe(false);
    });
  });

  describe('refresh', () => {
    it('asks the API again, as after signing in', async () => {
      const session = await sessionAnswered(null);

      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await refreshed;

      expect(session.account()).toEqual(ana);
      await expect(session.signedIn()).resolves.toBe(true);
    });

    it('keeps the answer to the last question when an earlier one arrives after it', async () => {
      const session = TestBed.inject(Session);
      const first = httpTesting.expectOne(sessionUrl);
      const refreshed = session.refresh();
      const second = httpTesting.match(sessionUrl)[0]!;

      second.flush(ana);
      await refreshed;
      first.flush(null);
      await settle();

      expect(session.account()).toEqual(ana);
    });

    it('makes signedIn wait for the new answer', async () => {
      const session = await sessionAnswered(null);

      void session.refresh();
      const signedIn = session.signedIn();
      httpTesting.expectOne(sessionUrl).flush(ana);

      await expect(signedIn).resolves.toBe(true);
    });
  });

  describe('signOut', () => {
    it('ends the session on the server, then forgets the account and every management link', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');
      localStorage.setItem('qando.voteToken.k3Jd9', 'vote-token');

      const signedOut = session.signOut();
      const request = httpTesting.expectOne(signOutUrl);
      expect(request.request.method).toBe('POST');
      expect(session.account()).toEqual(ana);
      expect(tokens.of('k3Jd9')).toBe('token-of-cena-de-verano');
      request.flush({ signedOut: true });
      await signedOut;

      expect(session.account()).toBeNull();
      await expect(session.signedIn()).resolves.toBe(false);
      expect(tokens.of('k3Jd9')).toBeNull();
      expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe('vote-token');
    });

    it('keeps no management link of an event answered afterwards', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      const token = tokens.toSend('key-of-cena');

      const signedOut = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await signedOut;
      tokens.keepSent('k3Jd9', token);

      expect(tokens.of('k3Jd9')).toBeNull();
      expect(tokens.toSend('key-of-cena')).not.toBe(token);
    });

    it('fails, keeping the account and the links, when the server could not end the session', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');

      const signedOut = session.signOut();
      httpTesting
        .expectOne(signOutUrl)
        .flush(
          { error: { code: 'INTERNAL_ERROR', message: 'Unexpected', details: [] } },
          { status: 500, statusText: 'Server Error' },
        );

      await expect(signedOut).rejects.toMatchObject({ status: 500 });
      expect(session.account()).toEqual(ana);
      expect(tokens.of('k3Jd9')).toBe('token-of-cena-de-verano');
    });

    it('stays signed out when an answer from before arrives afterwards', async () => {
      const session = await sessionAnswered(ana);
      void session.refresh();
      const before = httpTesting.expectOne(sessionUrl);

      const signedOut = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await signedOut;
      before.flush(ana);
      await settle();

      expect(session.account()).toBeNull();
    });
  });

  describe('signOuts', () => {
    it('goes up as the person asks to sign out, and once signed out', async () => {
      const session = await sessionAnswered(ana);
      expect(session.signOuts()).toBe(0);

      const signedOut = session.signOut();
      expect(session.signOuts()).toBe(1);
      expect(session.signOutsDone()).toBe(0);
      expect(lastSignOut()).toBeNull();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await signedOut;

      expect(session.signOuts()).toBe(2);
      expect(session.signOutsDone()).toBe(1);
      expect(lastSignOut()).not.toBeNull();
    });

    it('goes up as the person asks to delete the account, and once deleted', async () => {
      const session = await sessionAnswered(ana);

      const deleted = session.deleteAccount('482913');
      expect(session.signOuts()).toBe(1);
      expect(session.signOutsDone()).toBe(0);
      httpTesting.expectOne(deletionUrl).flush({ deleted: true, events: 1 });
      await deleted;

      expect(session.signOuts()).toBe(2);
      expect(session.signOutsDone()).toBe(1);
      expect(lastSignOut()).not.toBeNull();
    });

    it('goes up too when the account to delete had no session any more, as after a lost answer', async () => {
      const session = await sessionAnswered(ana);

      const deleted = session.deleteAccount('482913');
      signedOut(httpTesting.expectOne(deletionUrl));
      await deleted;

      expect(session.signOuts()).toBe(2);
      expect(session.signOutsDone()).toBe(1);
      expect(lastSignOut()).not.toBeNull();
    });

    it('stays as it is when the session expired', async () => {
      const session = await sessionAnswered(ana);

      const sent = session.sendDeletionCode();
      signedOut(httpTesting.expectOne(deletionCodeUrl));
      await sent;

      expect(session.signOuts()).toBe(0);
      expect(session.signOutsDone()).toBe(0);
      expect(lastSignOut()).toBeNull();
    });
  });

  describe('once the answer to a sign-out or a deletion was lost', () => {
    const asks = [
      {
        what: 'a sign-out',
        url: signOutUrl,
        ask: (session: Session) => session.signOut(),
      },
      {
        what: 'a deletion',
        url: deletionUrl,
        ask: (session: Session) => session.deleteAccount('482913'),
      },
    ];

    async function lost(
      session: Session,
      { url, ask }: (typeof asks)[number],
      answer: { status: number } | null = null,
    ): Promise<void> {
      const asked = ask(session);
      const request = httpTesting.expectOne(url);
      if (answer) request.flush(null, { ...answer, statusText: 'x' });
      else request.error(new ProgressEvent('error'));
      await expect(asked).rejects.toBeDefined();
    }

    /** The app opened again in the same browser. */
    function reloaded(): Session {
      return TestBed.runInInjectionContext(() => new Session());
    }

    it.each(asks)('$what, a session found ended after a reload was signed out', async (end) => {
      const session = await sessionAnswered(ana);
      TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');
      await lost(session, end);
      expect(session.account()).toEqual(ana);

      const again = reloaded();
      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();

      expect(again.account()).toBeNull();
      expect(again.signOutsDone()).toBe(1);
      expect(lastSignOut()).not.toBeNull();
      expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBeNull();
    });

    it.each(asks)('$what, a proxy answering for the server says nothing of it', async (end) => {
      const session = await sessionAnswered(ana);
      await lost(session, end, { status: 502 });

      const again = reloaded();
      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();

      expect(again.signOutsDone()).toBe(1);
    });

    it.each(asks)('$what, a new code to delete the account finds it signed out', async (end) => {
      const session = await sessionAnswered(ana);
      await lost(session, end);

      const sent = session.sendDeletionCode();
      signedOut(httpTesting.expectOne(deletionCodeUrl));

      await expect(sent).resolves.toBeNull();
      expect(session.signOutsDone()).toBe(1);
    });

    it('is still in doubt when a second try is refused, as the first may go on', async () => {
      const session = await sessionAnswered(ana);
      await lost(session, asks[1]!);
      await lost(session, asks[1]!, { status: 400 });

      const again = reloaded();
      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();

      expect(again.signOutsDone()).toBe(1);
    });

    it('expires as any other when the server refused it', async () => {
      const session = await sessionAnswered(ana);
      TestBed.inject(ManagementTokens).claim('k3Jd9', 'token-of-cena-de-verano');
      await lost(session, asks[1]!, { status: 400 });

      const again = reloaded();
      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();

      expect(again.account()).toBeNull();
      expect(again.signOutsDone()).toBe(0);
      expect(TestBed.inject(ManagementTokens).of('k3Jd9')).toBe('token-of-cena-de-verano');
    });

    it('expires as any other the next session, once it is known that the first was signed out', async () => {
      const session = await sessionAnswered(ana);
      const signedOutNow = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await signedOutNow;

      const again = reloaded();
      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();

      expect(again.signOutsDone()).toBe(0);
    });

    it('expires as any other the session of whoever signed in since', async () => {
      document.cookie = `${signedInMark}=ana-signed-in; path=/`;
      const session = await sessionAnswered(ana);
      await lost(session, asks[0]!);

      document.cookie = `${signedInMark}=luis-signed-in; path=/`;
      const again = reloaded();
      httpTesting.expectOne(sessionUrl).flush(luis);
      await settle();
      document.cookie = `${signedInMark}=; path=/; max-age=0`;
      const sent = again.sendDeletionCode();
      signedOut(httpTesting.expectOne(deletionCodeUrl));
      await sent;

      expect(again.account()).toBeNull();
      expect(again.signOutsDone()).toBe(0);
    });

    it('stays as it is while nobody answers who is signed in', async () => {
      const session = await sessionAnswered(ana);
      await lost(session, asks[0]!);

      const again = reloaded();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      expect(again.answered()).toBe(false);
      expect(again.signOutsDone()).toBe(0);
    });
  });

  describe('on a page the browser gives back as it was left', () => {
    function goAndComeBack(meanwhile: () => void, persisted = true): void {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted }));
      meanwhile();
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
    }

    afterEach(() => {
      document.cookie = `${signedInMark}=; path=/; max-age=0`;
    });

    it('forgets the account when somebody signed out meanwhile', async () => {
      const session = await sessionAnswered(ana);

      goAndComeBack(rememberSignOut);

      expect(session.account()).toBeNull();
      expect(session.signOutsDone()).toBe(1);
    });

    it('asks who is signed in when somebody else has signed in since', async () => {
      const session = await sessionAnswered(ana);

      goAndComeBack(() => {
        rememberSignOut();
        document.cookie = `${signedInMark}=luis-signed-in; path=/`;
      });
      httpTesting.expectOne(sessionUrl).flush(luis);
      await settle();

      expect(session.account()).toEqual(luis);
    });

    it('keeps the account when nobody signed out meanwhile, whoever did before', async () => {
      const session = await sessionAnswered(ana);
      rememberSignOut();

      goAndComeBack(() => undefined);

      expect(session.account()).toEqual(ana);
      expect(session.signOutsDone()).toBe(0);
    });

    it('leaves a page that is only opening to its own question', async () => {
      const session = await sessionAnswered(ana);

      goAndComeBack(rememberSignOut, false);

      expect(session.account()).toEqual(ana);
    });

    it('hears no more of it once the app is gone', async () => {
      const session = await sessionAnswered(ana);
      TestBed.resetTestingModule();

      goAndComeBack(rememberSignOut);

      expect(session.account()).toEqual(ana);
    });
  });

  describe('deleteAccount', () => {
    it('deletes the account with the code, then forgets it and every management link, telling how many events went with it', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');
      localStorage.setItem('qando.voteToken.k3Jd9', 'vote-token');

      const deleted = session.deleteAccount('482913');
      const request = httpTesting.expectOne(deletionUrl);
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ code: '482913' });
      expect(session.account()).toEqual(ana);
      expect(tokens.of('k3Jd9')).toBe('token-of-cena-de-verano');
      request.flush({ deleted: true, events: 2 });

      await expect(deleted).resolves.toBe(2);
      expect(session.account()).toBeNull();
      await expect(session.signedIn()).resolves.toBe(false);
      expect(tokens.of('k3Jd9')).toBeNull();
      expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe('vote-token');
    });

    it('fails, keeping the account and the links, when the code was refused', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');

      const deleted = session.deleteAccount('482914');
      httpTesting
        .expectOne(deletionUrl)
        .flush(
          { error: { code: 'WRONG_CODE', message: 'Wrong', details: [], attemptsLeft: 4 } },
          { status: 400, statusText: 'Bad Request' },
        );

      await expect(deleted).rejects.toMatchObject({ status: 400 });
      expect(session.account()).toEqual(ana);
      expect(tokens.of('k3Jd9')).toBe('token-of-cena-de-verano');
    });

    it('stays signed out when an answer from before arrives afterwards', async () => {
      const session = await sessionAnswered(ana);
      void session.refresh();
      const before = httpTesting.expectOne(sessionUrl);

      const deleted = session.deleteAccount('482913');
      httpTesting.expectOne(deletionUrl).flush({ deleted: true, events: 0 });
      await deleted;
      before.flush(ana);
      await settle();

      expect(session.account()).toBeNull();
    });

    it('answers null, forgetting the account and the links, when the server knew no session any more', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');

      const deleted = session.deleteAccount('482913');
      signedOut(httpTesting.expectOne(deletionUrl));

      await expect(deleted).resolves.toBeNull();
      expect(session.account()).toBeNull();
      expect(tokens.of('k3Jd9')).toBeNull();
    });

    it('fails, keeping the account and the links, when the answer was lost', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');

      const deleted = session.deleteAccount('482913');
      httpTesting.expectOne(deletionUrl).error(new ProgressEvent('error'));

      await expect(deleted).rejects.toMatchObject({ status: 0 });
      expect(session.account()).toEqual(ana);
      expect(tokens.of('k3Jd9')).toBe('token-of-cena-de-verano');
    });
  });

  describe('sendDeletionCode', () => {
    it('sends the code that deletes the account to its email, answering the seconds until another', async () => {
      const session = await sessionAnswered(ana);

      const sent = session.sendDeletionCode();
      const request = httpTesting.expectOne(deletionCodeUrl);
      expect(request.request.method).toBe('POST');
      request.flush({ sent: true, resendAfterSeconds: 30 });

      await expect(sent).resolves.toBe(30);
      expect(session.account()).toEqual(ana);
    });

    it('answers null, forgetting the account and the links, when the server knew no session any more', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');

      const sent = session.sendDeletionCode();
      signedOut(httpTesting.expectOne(deletionCodeUrl));

      await expect(sent).resolves.toBeNull();
      expect(session.account()).toBeNull();
      expect(tokens.of('k3Jd9')).toBeNull();
    });

    it('takes away the mark of a signed-in browser when the server knew no session any more', async () => {
      document.cookie = `${signedInMark}=1; path=/`;
      const session = await sessionAnswered(ana);
      expect(document.cookie).toContain(signedInMark);

      const sent = session.sendDeletionCode();
      signedOut(httpTesting.expectOne(deletionCodeUrl));
      await sent;

      expect(document.cookie).not.toContain(signedInMark);
    });

    it('forgets nothing when the answer without a session comes after a newer answer about it', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'token-of-cena-de-verano');
      const bea = { name: 'Bea', email: 'bea@example.com' };

      const sent = session.sendDeletionCode();
      const request = httpTesting.expectOne(deletionCodeUrl);
      // Another tab signed in meanwhile: this one asked again.
      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(bea);
      await refreshed;
      signedOut(request);

      await expect(sent).rejects.toMatchObject({ status: 401 });
      expect(session.account()).toEqual(bea);
      expect(tokens.of('k3Jd9')).toBe('token-of-cena-de-verano');
    });

    it('fails, keeping the account, when the code was not sent', async () => {
      const session = await sessionAnswered(ana);

      const sent = session.sendDeletionCode();
      httpTesting
        .expectOne(deletionCodeUrl)
        .flush(
          { error: { code: 'CODE_NOT_DELIVERED', message: 'Not delivered', details: [] } },
          { status: 502, statusText: 'Bad Gateway' },
        );

      await expect(sent).rejects.toMatchObject({ status: 502 });
      expect(session.account()).toEqual(ana);
    });
  });

  describe('changeName', () => {
    const anaMaria = { ...ana, name: 'Ana María' };

    it('gives the account the name, and takes the account as the API answers it', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName('  Ana María ');
      const request = httpTesting.expectOne({ method: 'PATCH', url: nameUrl });
      expect(request.request.body).toEqual({ name: 'Ana María' });
      expect(session.account()).toEqual(ana);
      request.flush(anaMaria);

      await expect(changed).resolves.toBe(true);
      expect(session.account()).toEqual(anaMaria);
    });

    it('answers false, forgetting the account, when the server knew no session any more', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName('Ana María');
      signedOut(httpTesting.expectOne(nameUrl));

      await expect(changed).resolves.toBe(false);
      expect(session.account()).toBeNull();
    });

    it('fails, keeping the name, when it was not changed', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName('Ana María');
      httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
      await settle();
      httpTesting.expectOne(sessionUrl).flush(ana);

      await expect(changed).rejects.toMatchObject({ status: 0 });
      expect(session.account()).toEqual(ana);
    });

    it('answers true when its answer was lost but the account has the name by then', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName('Ana María');
      httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
      await settle();
      httpTesting.expectOne(sessionUrl).flush(anaMaria);

      await expect(changed).resolves.toBe(true);
      expect(session.account()).toEqual(anaMaria);
    });

    it('rejects for the name last known too when nothing answers that it is the one saved', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName(ana.name);
      httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
      await settle();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));

      await expect(changed).rejects.toMatchObject({ status: 0 });
    });

    it('waits for the last question about the account when its own is replaced', async () => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(`${signedInMark}=1`);
      const session = await sessionAnswered(ana);
      const changed = session.changeName('Ana María');
      httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
      await settle();
      const replaced = httpTesting.expectOne(sessionUrl);
      window.dispatchEvent(new Event('focus'));
      vi.restoreAllMocks();
      const last = httpTesting.expectOne((request) => request !== replaced.request);

      replaced.flush(anaMaria);
      await settle();
      last.flush(anaMaria);

      await expect(changed).resolves.toBe(true);
      expect(session.account()).toEqual(anaMaria);
    });

    it('gives up after twenty seconds without an answer, and ten more asking for the account', async () => {
      vi.useFakeTimers();
      try {
        const session = TestBed.inject(Session);
        httpTesting.expectOne(sessionUrl).flush(ana);

        const changed = session.changeName('Ana María');
        const refused = expect(changed).rejects.toMatchObject({ name: 'TimeoutError' });
        const request = httpTesting.expectOne(nameUrl);
        await vi.advanceTimersByTimeAsync(19_999);
        expect(request.cancelled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(request.cancelled).toBe(true);

        const asked = httpTesting.expectOne(sessionUrl);
        await vi.advanceTimersByTimeAsync(9_999);
        expect(asked.cancelled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(asked.cancelled).toBe(true);
        await refused;
      } finally {
        vi.useRealTimers();
      }
    });

    it('is not undone by an answer about the session asked before it', async () => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(`${signedInMark}=1`);
      const session = await sessionAnswered(ana);
      document.dispatchEvent(new Event('visibilitychange'));
      vi.restoreAllMocks();
      const before = httpTesting.expectOne(sessionUrl);

      const changed = session.changeName('Ana María');
      httpTesting.expectOne(nameUrl).flush(anaMaria);
      await changed;
      before.flush(ana);
      await settle();

      expect(session.account()).toEqual(anaMaria);
    });

    it('takes a late answer that says what was learned meanwhile, asked again without one', async () => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(`${signedInMark}=1`);
      const session = await sessionAnswered(ana);
      const changed = session.changeName('Ana María');
      const request = httpTesting.expectOne(nameUrl);
      window.dispatchEvent(new Event('online'));
      vi.restoreAllMocks();
      httpTesting.expectOne(sessionUrl).flush(anaMaria);
      await settle();
      request.flush(anaMaria);
      await settle();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));

      await expect(changed).resolves.toBe(true);
      expect(session.settledName()).toBe('Ana María');
    });

    it('rejects, the name as it was, when its answer comes after another one and nothing says which holds', async () => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(`${signedInMark}=1`);
      const session = await sessionAnswered(ana);
      const changed = session.changeName('Ana María');
      const request = httpTesting.expectOne(nameUrl);
      window.dispatchEvent(new Event('online'));
      vi.restoreAllMocks();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await settle();
      const refused = expect(changed).rejects.toBeInstanceOf(Error);
      request.flush(anaMaria);
      await settle();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));

      await refused;
      expect(session.settledName()).toBe('Ana');
    });

    it.each([
      ['another one', 'Anita'],
      ['the one it had', 'Ana'],
    ])('keeps the name sent last, %s, when the answer before comes after', async (_, last) => {
      const session = await sessionAnswered(ana);
      const first = session.changeName('Ana María');
      const late = httpTesting.expectOne(nameUrl);
      const second = session.changeName(last);
      httpTesting
        .expectOne(({ body }) => (body as { name?: string } | null)?.name === last)
        .flush({ ...ana, name: last });
      await second;

      const refused = expect(first).rejects.toBeInstanceOf(Error);
      late.flush(anaMaria);
      await settle();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));

      await refused;
      expect(session.account()?.name).toBe(last);
    });

    it('does not doubt the name of an account that had one, whoever is signed in once its answer is lost', async () => {
      const session = await sessionAnswered(ana);
      const changed = session.changeName('Ana María');
      httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
      await settle();
      httpTesting.expectOne(sessionUrl).flush(luis);
      await expect(changed).rejects.toMatchObject({ status: 0 });

      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(anaMaria);
      await refreshed;

      expect(session.settledName()).toBe('Ana María');
    });

    it('asks who is signed in now when that changed while it was sent', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName('Ana María');
      const request = httpTesting.expectOne(nameUrl);
      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(luis);
      await refreshed;
      request.flush(anaMaria);
      await settle();
      httpTesting.expectOne(sessionUrl).flush(luis);

      await expect(changed).resolves.toBe(true);
      expect(session.account()).toEqual(luis);
    });

    it('stays signed out when this tab signed out while it was sent', async () => {
      const session = await sessionAnswered(ana);

      const changed = session.changeName('Ana María');
      const request = httpTesting.expectOne(nameUrl);
      const leaving = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await leaving;
      request.flush(anaMaria);
      await settle();
      httpTesting.expectOne(sessionUrl).flush(null);

      await expect(changed).resolves.toBe(true);
      expect(session.account()).toBeNull();
    });
  });

  describe('giveName', () => {
    const nameless = { ...ana, name: '' };

    it('names the account shown while it still has none, asking nothing first', async () => {
      const session = await sessionAnswered(nameless);

      const given = session.giveName(' Ana ', nameless);
      const request = httpTesting.expectOne({ method: 'PATCH', url: nameUrl });
      expect(request.request.body).toEqual({ name: 'Ana', ifStill: nameless });
      request.flush(ana);

      await expect(given).resolves.toBe(true);
      expect(session.account()).toEqual(ana);
    });

    it('gives the name corrected when the one found is one it sent, its answer lost', async () => {
      const session = await sessionAnswered(nameless);
      for (const lost of ['An', 'Anna']) {
        const given = session.giveName(lost, nameless);
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
        await expect(given).rejects.toMatchObject({ status: 0 });
      }

      const corrected = session.giveName('Ana', nameless);
      httpTesting.expectOne(nameUrl).flush({ ...ana, name: 'An' });
      await settle();
      const request = httpTesting.expectOne(nameUrl);
      expect(request.request.body).toEqual({ name: 'Ana', ifStill: { ...ana, name: 'An' } });
      request.flush(ana);

      await expect(corrected).resolves.toBe(true);
      expect(session.account()).toEqual(ana);
      expect(session.settledName()).toBe('Ana');
    });

    describe('once it could not give one, nor know whether it was saved', () => {
      const an = { ...ana, name: 'An' };
      let session: Session;

      beforeEach(async () => {
        document.cookie = `${signedInMark}=1; path=/`;
        session = await sessionAnswered(nameless);
        const given = session.giveName('An', nameless);
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
        await expect(given).rejects.toMatchObject({ status: 0 });
      });

      afterEach(() => {
        document.cookie = `${signedInMark}=; path=/; max-age=0`;
      });

      async function find(account: typeof ana): Promise<void> {
        window.dispatchEvent(new Event('online'));
        httpTesting.expectOne(sessionUrl).flush(account);
        await settle();
      }

      it('shows that name, found later, and does not count it as settled', async () => {
        await find(an);
        expect(session.account()).toEqual(an);
        expect(session.settledName()).toBe('');

        const refreshed = session.refresh();
        httpTesting.expectOne(sessionUrl).flush(an);
        await refreshed;
        expect(session.account()).toEqual(an);
        expect(session.settledName()).toBe('');
      });

      it('takes any other name found', async () => {
        await find(ana);

        expect(session.settledName()).toBe('Ana');
      });

      it('takes the same name in another account', async () => {
        const refreshed = session.refresh();
        httpTesting.expectOne(sessionUrl).flush({ email: 'bea@example.com', name: 'An' });
        await refreshed;

        expect(session.settledName()).toBe('An');
      });

      it('takes it once sent again and found saved', async () => {
        const again = session.giveName('An', nameless);
        httpTesting.expectOne(nameUrl).flush(an);

        await expect(again).resolves.toBe(true);
        expect(session.settledName()).toBe('An');
      });

      it('takes it, given elsewhere, once another was saved', async () => {
        const changed = session.changeName('Ana');
        httpTesting.expectOne(nameUrl).flush(ana);
        await changed;

        await find(an);

        expect(session.settledName()).toBe('An');
      });

      it('takes it, given elsewhere, once another was found saved', async () => {
        const changed = session.changeName('Ana');
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).flush(ana);
        await changed;

        await find(an);

        expect(session.settledName()).toBe('An');
      });

      it('does not count as settled either one the account menu could not give', async () => {
        const changed = session.changeName('Anna');
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
        await expect(changed).rejects.toMatchObject({ status: 0 });

        await find({ ...ana, name: 'Anna' });

        expect(session.settledName()).toBe('');
      });

      it('does not count as settled either one sent while the first was in doubt', async () => {
        const corrected = session.giveName('Ana', nameless);
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).flush(an);
        await expect(corrected).rejects.toMatchObject({ status: 0 });

        await find(ana);

        expect(session.settledName()).toBe('');
      });

      describe('and another account answers meanwhile', () => {
        const bea = { email: 'bea@example.com', name: 'Ana' };

        it('still doubts it when that account has the name typed next', async () => {
          const corrected = session.giveName('Ana', nameless);
          httpTesting.expectOne(nameUrl).flush(bea);
          await expect(corrected).resolves.toBe(false);
          expect(session.settledName()).toBe('Ana');

          await find(an);

          expect(session.settledName()).toBe('');
        });

        it('still doubts it, and the one typed next, when that answer was lost', async () => {
          const corrected = session.giveName('Ana', nameless);
          httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
          await settle();
          httpTesting.expectOne(sessionUrl).flush(bea);
          await expect(corrected).resolves.toBe(false);
          expect(session.settledName()).toBe('Ana');

          await find(an);
          expect(session.settledName()).toBe('');
          await find(ana);
          expect(session.settledName()).toBe('');
        });

        it('still doubts it when that account is given the same name', async () => {
          await find({ ...bea, name: '' });
          const given = session.giveName('An', { ...bea, name: '' });
          httpTesting.expectOne(nameUrl).flush({ ...bea, name: 'An' });
          await expect(given).resolves.toBe(true);
          expect(session.settledName()).toBe('An');

          await find(an);

          expect(session.settledName()).toBe('');
        });
      });

      it('still doubts it when it is sent again and that answer is lost too', async () => {
        await find(an);
        const again = session.giveName('An', an);
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
        await expect(again).rejects.toMatchObject({ status: 0 });

        expect(session.settledName()).toBe('');
      });
    });

    it('leaves the name the account was given elsewhere meanwhile', async () => {
      const session = await sessionAnswered(nameless);

      const given = session.giveName('Ana', nameless);
      httpTesting.expectOne(nameUrl).flush({ ...ana, name: 'Ana María' });

      await expect(given).resolves.toBe(true);
      httpTesting.expectNone(nameUrl);
      expect(session.settledName()).toBe('Ana María');
    });

    it.each([
      ['without a name', ''],
      ['with one', 'Bea'],
      ['with the same one', 'Ana'],
    ])('answers false for another account signed in meanwhile, %s', async (_, name) => {
      const session = await sessionAnswered(nameless);
      const bea = { email: 'bea@example.com', name };

      const given = session.giveName('Ana', nameless);
      httpTesting.expectOne(nameUrl).flush(bea);

      await expect(given).resolves.toBe(false);
      httpTesting.expectNone(nameUrl);
      expect(session.account()).toEqual(bea);
      expect(session.settledName()).toBe(name);
    });

    it('answers false when its answer was lost and another account with that name is found', async () => {
      const session = await sessionAnswered(nameless);

      const given = session.giveName('Ana', nameless);
      httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
      await settle();
      httpTesting.expectOne(sessionUrl).flush({ email: 'bea@example.com', name: 'Ana' });

      await expect(given).resolves.toBe(false);
    });

    it.each([
      ['without a name', ''],
      ['with one', 'Bea'],
    ])(
      'doubts the name of the account it was sent for, not of another found since, %s',
      async (_, name) => {
        const session = await sessionAnswered(nameless);
        const bea = { email: 'bea@example.com', name };
        const given = session.giveName('Ana', nameless);
        httpTesting.expectOne(nameUrl).error(new ProgressEvent('error'));
        await settle();
        httpTesting.expectOne(sessionUrl).flush(bea);
        await expect(given).rejects.toMatchObject({ status: 0 });

        const settledNameOf = async (account: typeof ana) => {
          const refreshed = session.refresh();
          httpTesting.expectOne(sessionUrl).flush(account);
          await refreshed;
          return session.settledName();
        };

        expect(await settledNameOf({ ...bea, name: 'Ana' })).toBe('Ana');
        expect(await settledNameOf(ana)).toBe('');
      },
    );

    describe('when the account is asked for as it is sent, and again without an answer', () => {
      let given: Promise<boolean>;

      async function answered(account: typeof ana): Promise<Session> {
        document.cookie = `${signedInMark}=1; path=/`;
        const session = await sessionAnswered(nameless);
        given = session.giveName('Ana', nameless);
        const request = httpTesting.expectOne(nameUrl);
        window.dispatchEvent(new Event('online'));
        document.cookie = `${signedInMark}=; path=/; max-age=0`;
        httpTesting.expectOne(sessionUrl).flush(nameless);
        await settle();
        request.flush(account);
        await settle();
        httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
        return session;
      }

      it('rejects, and writes over the name answered once it is corrected', async () => {
        const session = await answered(ana);
        await expect(given).rejects.toBeInstanceOf(Error);

        const corrected = session.giveName('Anna', nameless);
        httpTesting.expectOne(nameUrl).flush(ana);
        await settle();
        const request = httpTesting.expectOne(nameUrl);
        expect(request.request.body).toEqual({ name: 'Anna', ifStill: ana });
        request.flush({ ...ana, name: 'Anna' });

        await expect(corrected).resolves.toBe(true);
        expect(session.settledName()).toBe('Anna');
      });

      it('answers false for another account, whichever is known', async () => {
        const session = await answered(luis);

        await expect(given).resolves.toBe(false);
        expect(session.account()).toEqual(nameless);
      });
    });

    it('answers false when another account signed in while it was sent', async () => {
      const session = await sessionAnswered(nameless);

      const given = session.giveName('Ana', nameless);
      const request = httpTesting.expectOne(nameUrl);
      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(luis);
      await refreshed;
      request.flush(ana);
      await settle();
      httpTesting.expectOne(sessionUrl).flush(luis);

      await expect(given).resolves.toBe(false);
      expect(session.account()).toEqual(luis);
    });

    it('answers false when this tab signed out while it was sent, and does not doubt the name', async () => {
      const session = await sessionAnswered(nameless);

      const given = session.giveName('Ana', nameless);
      const request = httpTesting.expectOne(nameUrl);
      const leaving = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await leaving;
      request.flush(ana);
      await settle();
      httpTesting.expectOne(sessionUrl).flush(null);
      await expect(given).resolves.toBe(false);
      expect(session.account()).toBeNull();

      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await refreshed;
      expect(session.settledName()).toBe('Ana');
    });

    it('answers false when the server knew no session any more', async () => {
      const session = await sessionAnswered(nameless);

      const given = session.giveName('Ana', nameless);
      signedOut(httpTesting.expectOne(nameUrl));

      await expect(given).resolves.toBe(false);
      expect(session.account()).toBeNull();
    });
  });

  describe('with other tabs of the browser', () => {
    let otherTab: BroadcastChannel;
    let told: unknown[];

    beforeEach(() => {
      told = [];
      otherTab = new BroadcastChannel('qando.session');
      otherTab.onmessage = ({ data }: MessageEvent<unknown>) => told.push(data);
    });

    afterEach(() => {
      otherTab.close();
    });

    it('tells them as it is asked to sign out, and once it has, not when the server could not', async () => {
      const session = await sessionAnswered(ana);

      const failed = session.signOut();
      httpTesting.expectOne(signOutUrl).flush('down', { status: 500, statusText: 'Server Error' });
      await expect(failed).rejects.toBeDefined();
      const signedOut = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await signedOut;

      await vi.waitFor(() => {
        expect(told).toEqual(['signing-out', 'signing-out', 'signed-out']);
      });
    });

    it('tells them as it is asked to delete its account, and once it is deleted, not when it was not', async () => {
      const session = await sessionAnswered(ana);

      const refused = session.deleteAccount('482914');
      httpTesting
        .expectOne(deletionUrl)
        .flush(
          { error: { code: 'CODE_EXPIRED', message: 'Expired', details: [] } },
          { status: 400, statusText: 'Bad Request' },
        );
      await expect(refused).rejects.toBeDefined();
      const deleted = session.deleteAccount('482913');
      httpTesting.expectOne(deletionUrl).flush({ deleted: true, events: 1 });
      await deleted;

      await vi.waitFor(() => {
        expect(told).toEqual(['signing-out', 'signing-out', 'signed-out']);
      });
    });

    it('tells them that it expired when the server knew no session any more', async () => {
      const session = await sessionAnswered(ana);

      const sent = session.sendDeletionCode();
      signedOut(httpTesting.expectOne(deletionCodeUrl));
      await sent;

      await vi.waitFor(() => {
        expect(told).toEqual(['expired']);
      });
    });

    it.each([
      { heard: 'signed-out', signOuts: 1 },
      { heard: 'expired', signOuts: 0 },
    ])(
      'forgets the account once $heard is heard, $signOuts sign-outs',
      async ({ heard, signOuts }) => {
        const session = await sessionAnswered(ana);

        otherTab.postMessage(heard);

        await vi.waitFor(() => {
          expect(session.account()).toBeNull();
        });
        expect(session.signOuts()).toBe(signOuts);
        expect(session.signOutsDone()).toBe(signOuts);
      },
    );

    it('counts a sign-out asked in another tab before it is answered, its account kept', async () => {
      const session = await sessionAnswered(ana);

      otherTab.postMessage('signing-out');

      await vi.waitFor(() => {
        expect(session.signOuts()).toBe(1);
      });
      expect(session.signOutsDone()).toBe(0);
      expect(session.account()).toEqual(ana);
    });

    it('keeps no management link of an event answered once another tab signed out', async () => {
      document.cookie = `${signedInMark}=ana-signed-in; path=/`;
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      const token = tokens.toSend('key-of-cena');

      document.cookie = `${signedInMark}=luis-signed-in; path=/`;
      otherTab.postMessage('signed-out');
      await vi.waitFor(() => {
        expect(session.account()).toBeNull();
      });
      httpTesting.expectOne(sessionUrl).flush(luis);
      await settle();
      tokens.keepSent('k3Jd9', token);

      expect(tokens.of('k3Jd9')).toBeNull();
      document.cookie = `${signedInMark}=; path=/; max-age=0`;
    });

    it('tells them to ask again once a code signed in', async () => {
      const session = await sessionAnswered(null);

      const refreshed = session.refresh();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await refreshed;

      await vi.waitFor(() => {
        expect(told).toEqual(['signed-in']);
      });
    });

    it('tells them nothing when it only asks again after a question without an answer', async () => {
      const session = TestBed.inject(Session);
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();
      const signedIn = session.signedIn();
      await settle();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await signedIn;

      // A message would have arrived by the time this one of the test's own does.
      const echo = new BroadcastChannel('qando.session');
      echo.postMessage('echo');
      await vi.waitFor(() => {
        expect(told).toEqual(['echo']);
      });
      echo.close();
    });

    it('forgets the account and the management links when another tab signs out, asking nothing', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
        throw new DOMException('refused', 'QuotaExceededError');
      });
      tokens.claim('k3Jd9', 'kept-by-this-tab-alone');
      vi.restoreAllMocks();
      expect(tokens.of('k3Jd9')).not.toBeNull();
      void session.refresh();
      const before = httpTesting.expectOne(sessionUrl);

      otherTab.postMessage('signed-out');

      await vi.waitFor(() => {
        expect(session.account()).toBeNull();
      });
      expect(tokens.of('k3Jd9')).toBeNull();
      before.flush(ana);
      await settle();
      expect(session.account()).toBeNull();
      await expect(session.signedIn()).resolves.toBe(false);
    });

    it('asks the API again when another tab signs in', async () => {
      const session = await sessionAnswered(null);

      otherTab.postMessage('signed-in');

      await vi.waitFor(() => {
        httpTesting.expectOne(sessionUrl).flush(ana);
      });
      await expect(session.signedIn()).resolves.toBe(true);
      expect(session.account()).toEqual(ana);
    });

    describe('when another tab signs in as a name is given', () => {
      async function answeredBeforeTheAccount() {
        const session = await sessionAnswered(ana);
        const given = session.giveName('Ana', ana);
        const request = httpTesting.expectOne(nameUrl);
        otherTab.postMessage('signed-in');
        const asked = await vi.waitFor(() => httpTesting.expectOne(sessionUrl));
        request.flush(ana);
        await settle();
        return { session, given, asked, again: httpTesting.expectOne(sessionUrl) };
      }

      it('answers false when the account is another one by then', async () => {
        const { session, given, asked, again } = await answeredBeforeTheAccount();

        again.flush(luis);
        asked.flush(luis);

        await expect(given).resolves.toBe(false);
        expect(session.account()).toEqual(luis);
      });

      it('rejects when nothing says which account it is', async () => {
        const { given, asked, again } = await answeredBeforeTheAccount();

        again.error(new ProgressEvent('error'));

        await expect(given).rejects.toBeInstanceOf(Error);
        asked.flush(luis);
      });
    });

    it('keeps its account until the answer, when another tab signs in', async () => {
      const session = await sessionAnswered(ana);

      otherTab.postMessage('signed-in');
      const asked = await vi.waitFor(() => httpTesting.expectOne(sessionUrl));

      expect(session.account()).toEqual(ana);
      asked.flush(luis);
      await settle();
      expect(session.account()).toEqual(luis);
    });

    it('leaves the session opened since, when it hears late that another tab signed out', async () => {
      const session = await sessionAnswered(ana);
      const tokens = TestBed.inject(ManagementTokens);
      tokens.claim('k3Jd9', 'kept-since-the-sign-out');
      document.cookie = `${signedInMark}=1; path=/`;

      otherTab.postMessage('signed-out');
      await vi.waitFor(() => {
        expect(session.account()).toBeNull();
      });
      httpTesting.expectOne(sessionUrl).flush(luis);
      await settle();

      expect(session.account()).toEqual(luis);
      expect(tokens.of('k3Jd9')).toBe('kept-since-the-sign-out');
      expect(document.cookie).toContain(signedInMark);
      document.cookie = `${signedInMark}=; path=/; max-age=0`;
    });

    it('stops listening to them once the app is gone', async () => {
      const session = await sessionAnswered(ana);

      TestBed.resetTestingModule();
      otherTab.postMessage('signed-out');
      const echo = new BroadcastChannel('qando.session');
      echo.postMessage('echo');
      await vi.waitFor(() => {
        expect(told).toEqual(['echo']);
      });
      echo.close();

      expect(session.account()).toEqual(ana);
    });
  });

  describe('as its tab comes to the front', () => {
    function comesToTheFront(): void {
      document.dispatchEvent(new Event('visibilitychange'));
    }

    beforeEach(() => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(`${signedInMark}=1`);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each([
      ['none', null, comesToTheFront],
      ['another one', ana, comesToTheFront],
      ['the same one with another name', { ...luis, name: 'Lucho' }, comesToTheFront],
      ['another one, in a window beside', ana, () => window.dispatchEvent(new Event('focus'))],
      ['another one, once back online', ana, () => window.dispatchEvent(new Event('online'))],
    ])('learns of an account signed in where no tab is told, having %s', async (_, had, comes) => {
      const session = await sessionAnswered(had);

      comes();
      httpTesting.expectOne(sessionUrl).flush(luis);
      await settle();

      expect(session.account()).toEqual(luis);
      await expect(session.signedIn()).resolves.toBe(true);
    });

    it('keeps its account as it is when the answer is the same one, none, or does not come', async () => {
      const session = await sessionAnswered(ana);
      const account = session.account();

      comesToTheFront();
      httpTesting.expectOne(sessionUrl).flush({ ...ana });
      await settle();
      comesToTheFront();
      httpTesting.expectOne(sessionUrl).flush(null);
      await settle();
      comesToTheFront();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      expect(session.account()).toBe(account);
      expect(session.answered()).toBe(true);
    });

    it('asks again when a page needs to know, after no answer without an account', async () => {
      const session = await sessionAnswered(null);
      comesToTheFront();
      httpTesting.expectOne(sessionUrl).error(new ProgressEvent('error'));
      await settle();

      const signedIn = session.signedIn();
      await settle();
      httpTesting.expectOne(sessionUrl).flush(ana);

      await expect(signedIn).resolves.toBe(true);
    });

    it('has a page that needs to know wait for the answer on its way, without an account', async () => {
      const session = await sessionAnswered(null);
      comesToTheFront();
      const asked = httpTesting.expectOne(sessionUrl);

      const signedIn = session.signedIn();
      asked.flush(ana);

      await expect(signedIn).resolves.toBe(true);
    });

    it('asks nothing over the question of a code that has just signed in', async () => {
      const session = await sessionAnswered(null);
      const refreshed = session.refresh();
      const asked = httpTesting.expectOne(sessionUrl);

      comesToTheFront();

      httpTesting.expectNone(sessionUrl);
      asked.flush(ana);
      await refreshed;
      expect(session.account()).toEqual(ana);
    });

    it('takes the answer to its last question, whichever comes first', async () => {
      const session = await sessionAnswered(ana);
      comesToTheFront();
      const before = httpTesting.expectOne(sessionUrl);
      comesToTheFront();
      const last = httpTesting.expectOne((request) => request !== before.request);

      before.flush(ana);
      await settle();
      last.flush(luis);
      await settle();

      expect(session.account()).toEqual(luis);
    });

    it('has an answer once it finds an account, though another question failed meanwhile', async () => {
      const session = await sessionAnswered(ana);
      void session.refresh();
      const failing = httpTesting.expectOne(sessionUrl);
      comesToTheFront();
      const found = httpTesting.expectOne((request) => request !== failing.request);

      failing.error(new ProgressEvent('error'));
      await settle();
      expect(session.answered()).toBe(false);
      found.flush(luis);
      await settle();

      expect(session.account()).toEqual(luis);
      expect(session.answered()).toBe(true);
    });

    it('takes a late answer without a session as about the one before', async () => {
      const session = await sessionAnswered(ana);
      const sent = session.sendDeletionCode();
      const late = httpTesting.expectOne(deletionCodeUrl);

      comesToTheFront();
      httpTesting.expectOne(sessionUrl).flush(ana);
      await settle();
      signedOut(late);

      await expect(sent).rejects.toMatchObject({ status: 401 });
      expect(session.account()).toEqual(ana);
    });

    it('drops what it learns once this tab has signed out meanwhile', async () => {
      const session = await sessionAnswered(ana);
      comesToTheFront();
      const before = httpTesting.expectOne(sessionUrl);

      const leaving = session.signOut();
      httpTesting.expectOne(signOutUrl).flush({ signedOut: true });
      await leaving;
      before.flush(ana);
      await settle();

      expect(session.account()).toBeNull();
    });

    it('asks nothing before the first answer, nor while the server says nobody is signed in', async () => {
      TestBed.inject(Session);
      const first = httpTesting.expectOne(sessionUrl);
      comesToTheFront();
      httpTesting.expectNone(sessionUrl);
      first.flush(null);
      await settle();
      vi.spyOn(document, 'cookie', 'get').mockReturnValue('');

      comesToTheFront();

      httpTesting.expectNone(sessionUrl);
    });

    it('asks nothing as it goes to the back, nor once the app is gone', async () => {
      await sessionAnswered(ana);
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      comesToTheFront();
      httpTesting.expectNone(sessionUrl);
      TestBed.resetTestingModule();
      hidden.mockClear();

      comesToTheFront();
      window.dispatchEvent(new Event('focus'));

      expect(hidden).not.toHaveBeenCalled();
    });
  });
});
