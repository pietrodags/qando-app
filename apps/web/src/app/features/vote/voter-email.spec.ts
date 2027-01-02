import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type WritableSignal, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type SignedInAccount, signedInMark } from '@qando/contracts/auth';
import { type MyVote } from '@qando/contracts/public-events';
import { Session } from '../../core/auth/session';
import { VoterEmail } from './voter-email';

const event = '/api/public/events/k3Jd9';
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const evasVote: MyVote = { name: 'Eva', votes: { a: 'unavailable', b: 'available' } };
const ana: SignedInAccount = { email: 'ana@example.com', name: 'Ana' };
const luis: SignedInAccount = { email: 'luis@example.com', name: 'Luis' };
const sent = { sent: true, resendAfterSeconds: 30 };
const evas = { email: 'eva@example.com', token: 'evasevasevasevasevasev' };
const luiss = { email: 'luis@example.com', token: 'luisluisluisluisluislu' };

const alreadyVoted = { error: { code: 'ALREADY_VOTED', message: 'voted', details: [] } };
const wrongCode = {
  error: { code: 'WRONG_CODE', message: 'wrong', details: [], attemptsLeft: 4 },
};
const unauthenticated = {
  error: { code: 'UNAUTHENTICATED', message: 'no session', details: [] },
};
const rateLimited = { error: { code: 'RATE_LIMITED', message: 'Too many', details: [] } };
const tokenTaken = {
  error: { code: 'VALIDATION_FAILED', message: 'taken', details: [{ code: 'VOTE_TOKEN_TAKEN' }] },
};
const votingClosed = { error: { code: 'VOTING_CLOSED', message: 'closed', details: [] } };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('VoterEmail', () => {
  let httpTesting: HttpTestingController;
  let eventId: WritableSignal<string>;
  let browserVote: WritableSignal<MyVote | null>;
  let asksEmail: WritableSignal<boolean>;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    eventId = signal('k3Jd9');
    browserVote = signal<MyVote | null>(null);
    asksEmail = signal(true);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    document.cookie = `${signedInMark}=; path=/; max-age=0`;
  });

  function unanswered(asked: string | null = null): VoterEmail {
    return TestBed.runInInjectionContext(
      () =>
        new VoterEmail(
          eventId,
          browserVote,
          computed(() => (eventId() === 'k3Jd9' ? asked : null)),
          asksEmail,
        ),
    );
  }

  async function voterEmail(
    account: SignedInAccount | null = null,
    asked: string | null = null,
    vote: MyVote | null | 'unread' = null,
  ): Promise<VoterEmail> {
    const email = unanswered(asked);
    httpTesting.expectOne('/api/auth/session').flush(account);
    if (account) await readVoteOf(account, vote);
    return email;
  }

  async function readVoteOf(account: SignedInAccount, vote: MyVote | null | 'unread' = null) {
    await settle();
    TestBed.tick();
    await settle();
    const reading = httpTesting.expectOne(`/api/public/events/${eventId()}/account-vote`);
    if (vote === 'unread') refuse(reading, 500, {});
    else reading.flush({ email: account.email, vote });
    await settle();
  }

  async function signIn(account: SignedInAccount | null): Promise<void> {
    const signingIn = TestBed.inject(Session).refresh();
    httpTesting.expectOne('/api/auth/session').flush(account);
    await signingIn;
    if (account) await readVoteOf(account);
  }

  async function signOut(): Promise<void> {
    const signingOut = TestBed.inject(Session).signOut();
    httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
    await signingOut;
  }

  async function request(
    path: 'voter-code' | 'voter-email' | 'participations' | 'participations/mine',
  ): Promise<TestRequest> {
    await settle();
    return httpTesting.expectOne(`${event}/${path}`);
  }

  function refuse(refused: TestRequest, status: number, body: object, headers = {}): void {
    refused.flush(body, { status, statusText: 'Refused', headers });
  }

  async function confirmed(email: VoterEmail, vote: MyVote | null = null): Promise<void> {
    email.type('eva@example.com');
    const confirming = email.confirm(evas, '482915');
    (await request('voter-email')).flush({ vote });
    await confirming;
  }

  async function refusedAsVoted(): Promise<VoterEmail> {
    const email = await voterEmail();
    await confirmed(email);
    const casting = email.cast({ name: 'Eva', votes: {} });
    await settle();
    refuse(httpTesting.expectOne(`${event}/participations`), 409, alreadyVoted);
    await expect(casting).rejects.toMatchObject({ status: 409 });
    return email;
  }

  describe('of a voter this browser knows nothing of', () => {
    it('is asked in a field, with no vote', async () => {
      const email = await voterEmail();

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });

    it('keeps in the field what is typed', async () => {
      const email = await voterEmail();

      email.type('eva@exa');

      expect(email.shown()).toEqual({ kind: 'field', email: 'eva@exa' });
    });

    it('gives way to whoever signs in in another tab', async () => {
      const email = await voterEmail();
      email.type('eva@exa');

      await signIn(ana);

      expect(email.shown()).toEqual({
        kind: 'account',
        email: 'ana@example.com',
        voted: false,
        found: false,
      });
    });

    it('is sent a code as it is given, trimmed and in lower case', async () => {
      const email = await voterEmail();
      email.type(' Eva@Example.com ');

      const giving = email.give();
      const code = await request('voter-code');
      expect(code.request.method).toBe('POST');
      expect(code.request.body).toEqual({ email: 'eva@example.com' });
      code.flush(sent);

      await expect(giving).resolves.toEqual({
        kind: 'codeSent',
        email: 'eva@example.com',
        token: expect.stringMatching(TOKEN) as string,
        resendAfterSeconds: 30,
      });
      expect(email.shown().kind).toBe('field');
    });

    it('is sent another code on request, saying when the next may be asked', async () => {
      const email = await voterEmail();

      const sending = email.sendCode('eva@example.com');
      const code = await request('voter-code');
      expect(code.request.body).toEqual({ email: 'eva@example.com' });
      code.flush(sent);

      await expect(sending).resolves.toBe(30);
    });

    it('is read once its code is right, and lets the vote go on when it has none', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');

      const confirming = email.confirm(evas, '482915');
      const confirmation = await request('voter-email');
      expect(confirmation.request.body).toEqual({ email: 'eva@example.com', code: '482915' });
      confirmation.flush({ vote: null });

      await expect(confirming).resolves.toBe('ready');
      expect(email.shown()).toEqual({ kind: 'read', email: 'eva@example.com' });
      expect(email.vote()).toBeNull();
      await expect(email.give()).resolves.toEqual({ kind: 'ready' });
    });

    it('finds the vote the email has, which the voter is to see before going on', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');

      const confirming = email.confirm(evas, '482915');
      (await request('voter-email')).flush({ vote: evasVote });

      await expect(confirming).resolves.toBe('found');
      expect(email.vote()).toEqual(evasVote);
      await expect(email.give()).resolves.toEqual({ kind: 'ready' });
    });

    it('stays asked when the code is wrong', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');

      const confirming = email.confirm(evas, '111111');
      refuse(await request('voter-email'), 400, wrongCode);

      await expect(confirming).rejects.toMatchObject({ error: wrongCode });
      expect(email.shown()).toEqual({ kind: 'field', email: 'eva@example.com' });
      expect(email.failure()).toBeNull();
    });
  });

  describe('whose code could not be sent', () => {
    async function notSent(email: VoterEmail): Promise<void> {
      email.type('eva@example.com');
      const giving = email.give();
      refuse(await request('voter-code'), 429, rateLimited, { 'Retry-After': '42' });
      await expect(giving).rejects.toMatchObject({ status: 429 });
    }

    it('says so, and for how long', async () => {
      const email = await voterEmail();

      await notSent(email);

      expect(email.failure()).toEqual({ of: 'code', failure: { kind: 'limited', seconds: 42 } });
    });

    it('says nothing of it for another email', async () => {
      const email = await voterEmail();
      await notSent(email);

      email.type('eva@example.co');

      expect(email.failure()).toBeNull();
    });

    it('says nothing of it as it is sent again', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');
      const giving = email.give();
      refuse(await request('voter-code'), 502, {});
      await expect(giving).rejects.toBeDefined();
      expect(email.failure()).toEqual({ of: 'code', failure: { kind: 'failed' } });

      const again = email.give();
      expect(email.failure()).toBeNull();
      (await request('voter-code')).flush(sent);
      await again;
    });

    it('says nothing of it in another event', async () => {
      const email = await voterEmail();
      await notSent(email);

      eventId.set('m8Qz2');

      expect(email.failure()).toBeNull();
    });
  });

  describe('of whoever is signed in', () => {
    it('is the account’s, with no vote', async () => {
      const email = await voterEmail(ana);

      expect(email.shown()).toEqual({
        kind: 'account',
        email: 'ana@example.com',
        voted: false,
        found: false,
      });
      expect(email.vote()).toBeNull();
    });

    it('is confirmed by the session, with no code', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      const confirmation = await request('voter-email');
      expect(confirmation.request.body).toEqual({ email: 'ana@example.com' });
      confirmation.flush({ vote: null });

      await expect(giving).resolves.toEqual({ kind: 'ready' });
      await expect(email.give()).resolves.toEqual({ kind: 'ready' });
    });

    it('comes with the vote it has, which goes on once seen', async () => {
      const email = await voterEmail(ana, null, evasVote);
      expect(email.shown()).toEqual({
        kind: 'account',
        email: 'ana@example.com',
        voted: true,
        found: false,
      });
      expect(email.vote()).toEqual(evasVote);

      const giving = email.give();
      (await request('voter-email')).flush({ vote: evasVote });

      await expect(giving).resolves.toEqual({ kind: 'ready' });
    });

    it('finds the vote that could not be read, before it is replaced', async () => {
      const email = await voterEmail(ana, null, 'unread');
      expect(email.vote()).toBeNull();

      const giving = email.give();
      (await request('voter-email')).flush({ vote: evasVote });

      await expect(giving).resolves.toEqual({ kind: 'found' });
      expect(email.vote()).toEqual(evasVote);
    });

    it('is the account’s where somebody else has voted, or waited for a code', async () => {
      browserVote.set(evasVote);
      const email = await voterEmail(ana, 'eva@example.com');

      expect(email.shown()).toEqual({
        kind: 'account',
        email: 'ana@example.com',
        voted: false,
        found: false,
      });
      expect(email.vote()).toBeNull();
    });

    it('casts the vote of the account, whatever vote the browser holds', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', 'heldheldheldheldheldhe');
      const email = await voterEmail(ana);
      const giving = email.give();
      (await request('participations/mine')).flush(evasVote);
      refuse(await request('voter-email'), 400, tokenTaken);
      const confirmation = await request('voter-email');
      confirmation.flush({ vote: null });
      await giving;

      const casting = email.cast({ name: 'Ana', votes: {} });
      await settle();
      const cast = httpTesting.expectOne(`${event}/participations`);
      expect(cast.request.headers.get('x-vote-token')).toBe(
        confirmation.request.headers.get('x-vote-token'),
      );
      cast.flush({ participationId: '6f1c2a0e-0000-4000-8000-0000000000aa' });
      await casting;
    });

    it('is sent a code when the session has ended, and is the account’s no more', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      refuse(await request('voter-email'), 401, unauthenticated);
      await settle();
      httpTesting.expectOne('/api/auth/session').flush(null);
      (await request('voter-code')).flush(sent);

      await expect(giving).resolves.toEqual({
        kind: 'codeSent',
        email: 'ana@example.com',
        token: expect.stringMatching(TOKEN) as string,
        resendAfterSeconds: 30,
      });
      expect(email.shown()).toEqual({ kind: 'field', email: 'ana@example.com' });
    });

    it('is sent no code when the session is of somebody else by now', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      refuse(await request('voter-email'), 401, unauthenticated);
      await settle();
      httpTesting.expectOne('/api/auth/session').flush(luis);

      await expect(giving).resolves.toBeNull();
      await readVoteOf(luis);
      expect(email.shown()).toMatchObject({ kind: 'account', email: 'luis@example.com' });
    });

    it('is not confirmed when its session is refused and stands, and says so', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      refuse(await request('voter-email'), 401, unauthenticated);
      await settle();
      httpTesting.expectOne('/api/auth/session').flush(ana);

      await expect(giving).rejects.toMatchObject({ status: 401 });
      expect(email.failure()).toEqual({ of: 'confirmation', failure: { kind: 'failed' } });
    });

    it('is sent no code when the session could not be asked, and says so', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      refuse(await request('voter-email'), 500, {});

      await expect(giving).rejects.toMatchObject({ status: 500 });
      expect(email.failure()).toEqual({ of: 'confirmation', failure: { kind: 'failed' } });
    });

    it('is to be confirmed anew once asked again, its vote gone', async () => {
      const email = await voterEmail(ana, null, evasVote);

      email.ask('ana@example.com');

      expect(email.shown()).toEqual({
        kind: 'account',
        email: 'ana@example.com',
        voted: false,
        found: false,
      });
      const giving = email.give();
      (await request('voter-email')).flush({ vote: null });
      await expect(giving).resolves.toEqual({ kind: 'ready' });
    });

    it('goes with the session, ended in another tab', async () => {
      const email = await voterEmail(ana, null, evasVote);

      await signOut();

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });

    it('gives way to an empty field once its session ends, whatever vote the browser holds', async () => {
      browserVote.set(evasVote);
      const email = await voterEmail(ana);

      await signOut();

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });

    it.each([
      ['is confirmed', { vote: null }, 200],
      ['cannot be confirmed', {}, 500],
      ['is refused', unauthenticated, 401],
    ])('goes on with nothing when its session ends as it %s', async (_how, body, status) => {
      const email = await voterEmail(ana);
      const giving = email.give().catch(() => null);
      const confirmation = await request('voter-email');

      await signOut();
      confirmation.flush(body, { status, statusText: 'Late' });

      await expect(giving).resolves.toBeNull();
      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.failure()).toBeNull();
    });
  });

  describe('of the code confirmed as somebody signs in in another tab', () => {
    it('is not whose vote goes on', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');
      const confirming = email.confirm(evas, '482915');
      const confirmation = await request('voter-email');

      await signIn(ana);
      confirmation.flush({ vote: null });

      await expect(confirming).resolves.toBeNull();
      expect(email.shown()).toMatchObject({ kind: 'account', email: 'ana@example.com' });
    });
  });

  describe('until it is known who votes', () => {
    it('waits for the account where the browser is marked as signed in, and for its vote', async () => {
      document.cookie = `${signedInMark}=1; path=/`;
      const email = unanswered();
      expect(email.ready()).toBe(false);

      httpTesting.expectOne('/api/auth/session').flush(ana);
      TestBed.tick();
      expect(email.ready()).toBe(false);

      await readVoteOf(ana);
      expect(email.ready()).toBe(true);
    });

    it('waits for nothing without the mark', () => {
      const email = unanswered();

      expect(email.ready()).toBe(true);
      httpTesting.expectOne('/api/auth/session').flush(null);
    });

    it('waits for nothing, nor reads any vote, in an event that asks for no email', async () => {
      document.cookie = `${signedInMark}=1; path=/`;
      asksEmail.set(false);
      browserVote.set(evasVote);
      const email = unanswered();
      expect(email.ready()).toBe(true);

      httpTesting.expectOne('/api/auth/session').flush(ana);
      TestBed.tick();
      await settle();

      expect(email.ready()).toBe(true);
      expect(email.vote()).toEqual(evasVote);
    });
  });

  describe('when this browser holds a vote', () => {
    it('is not asked: the vote stands', async () => {
      browserVote.set(evasVote);
      const email = await voterEmail();

      expect(email.shown()).toEqual({ kind: 'kept' });
      expect(email.vote()).toEqual(evasVote);
      await expect(email.give()).resolves.toEqual({ kind: 'ready' });
    });

    it('is asked in an empty field to vote with another, which has no vote', async () => {
      browserVote.set(evasVote);
      const email = await voterEmail();

      email.ask();

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });
  });

  it('is asked again with the email a code went to', async () => {
    const email = await voterEmail();

    email.ask('eva@example.com');

    expect(email.shown()).toEqual({ kind: 'field', email: 'eva@example.com' });
  });

  it('is in its field from the start when it was asked already, whatever vote is known here', async () => {
    browserVote.set(evasVote);
    const email = await voterEmail(null, 'luis@example.com');

    expect(email.shown()).toEqual({ kind: 'field', email: 'luis@example.com' });
    expect(email.vote()).toBeNull();
  });

  it('is not asked from the start again once an account has signed in and out', async () => {
    const email = await voterEmail(null, 'luis@example.com');
    await signIn(ana);

    await signOut();

    expect(email.shown()).toEqual({ kind: 'field', email: '' });
  });

  it('casts its vote with the token confirmed, whatever vote the browser holds', async () => {
    localStorage.setItem('qando.voteToken.k3Jd9', 'heldheldheldheldheldhe');
    browserVote.set(evasVote);
    const email = await voterEmail();
    email.ask();
    email.type('luis@example.com');
    const confirming = email.confirm(luiss, '482915');
    const confirmation = await request('voter-email');
    confirmation.flush({ vote: null });
    await confirming;

    const casting = email.cast({ name: 'Luis', votes: {} });
    await settle();
    const cast = httpTesting.expectOne(`${event}/participations`);
    expect(cast.request.headers.get('x-vote-token')).toBe(
      confirmation.request.headers.get('x-vote-token'),
    );
    cast.flush({ participationId: '6f1c2a0e-0000-4000-8000-0000000000aa' });
    await casting;
  });

  describe('that voted from another device since it was confirmed', () => {
    it('finds that vote', async () => {
      const email = await refusedAsVoted();

      const reading = email.findVote();
      await settle();
      httpTesting.expectOne(`${event}/participations/mine`).flush(evasVote);

      await expect(reading).resolves.toBe(true);
      expect(email.vote()).toEqual(evasVote);
      expect(email.shown()).toEqual({ kind: 'read', email: 'eva@example.com' });
    });

    it('is asked again when the vote cannot be read, for it to be seen before it is replaced', async () => {
      const email = await refusedAsVoted();

      const reading = email.findVote();
      await settle();
      refuse(httpTesting.expectOne(`${event}/participations/mine`), 500, {});

      await expect(reading).resolves.toBe(false);
      expect(email.shown()).toEqual({ kind: 'field', email: 'eva@example.com' });
    });
  });

  describe('of an account that voted from another device since it was confirmed', () => {
    async function givenBySession(): Promise<VoterEmail> {
      const email = await voterEmail(ana);
      const giving = email.give();
      (await request('voter-email')).flush({ vote: null });
      await giving;
      return email;
    }

    it('finds that vote', async () => {
      const email = await givenBySession();

      const reading = email.findVote();
      (await request('participations/mine')).flush(evasVote);

      await expect(reading).resolves.toBe(true);
      expect(email.shown()).toEqual({
        kind: 'account',
        email: 'ana@example.com',
        voted: true,
        found: true,
      });
    });

    it('is to be confirmed anew when the vote cannot be read', async () => {
      const email = await givenBySession();

      const reading = email.findVote();
      refuse(await request('participations/mine'), 500, {});
      await expect(reading).resolves.toBe(false);

      const giving = email.give();
      (await request('voter-email')).flush({ vote: evasVote });
      await expect(giving).resolves.toEqual({ kind: 'found' });
    });
  });

  describe('read again, once voting has closed', () => {
    it('is the vote of the account signed in', async () => {
      const email = await voterEmail(ana);

      const reading = email.read();
      httpTesting
        .expectOne(`${event}/account-vote`)
        .flush({ email: 'ana@example.com', vote: evasVote });

      await expect(reading).resolves.toEqual({ kind: 'voted', vote: evasVote });
    });

    describe('with no session', () => {
      const refusedLate = { error: { code: 'VOTING_CLOSED', message: 'x', details: [] } };

      it('is none where nothing was sent', async () => {
        const email = await voterEmail();

        await expect(email.read()).resolves.toEqual({ kind: 'none' });
      });

      it.each([
        ['is the one sent from here, when only its answer was lost', 200, evasVote, 'voted'],
        ['is none when it never arrived', 403, {}, 'none'],
        ['may be there or not when that cannot be read', 500, {}, 'unread'],
      ])('%s, whatever link another tab has opened since', async (_what, status, body, kind) => {
        const email = await voterEmail();
        const casting = email.cast({ name: 'Eva', votes: {} });
        const sent = await request('participations');
        refuse(sent, 409, refusedLate);
        await expect(casting).rejects.toBeDefined();
        localStorage.setItem('qando.voteToken.k3Jd9', 'gnBC8IUdhskzM84pbChyLw');

        const reading = email.read();
        const asked = await request('participations/mine');
        asked.flush(body, { status, statusText: 'Answered' });

        await expect(reading).resolves.toHaveProperty('kind', kind);
        expect(asked.request.headers.get('x-vote-token')).toBe(
          sent.request.headers.get('x-vote-token'),
        );
      });
    });
  });

  describe('once the page goes to another event', () => {
    it('starts anew', async () => {
      const email = await voterEmail();
      await confirmed(email, evasVote);

      eventId.set('m8Qz2');

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });

    it.each([
      ['confirmed', 200, { vote: null }],
      ['asked to be confirmed with a code, its session ended', 401, unauthenticated],
    ])('goes on with nothing for one just %s', async (_what, status, body) => {
      const email = await voterEmail(ana);
      const giving = email.give();
      const confirming = await request('voter-email');

      eventId.set('m8Qz2');
      confirming.flush(body, { status, statusText: 'Answered' });

      await expect(giving).resolves.toBeNull();
      await readVoteOf(ana);
    });

    it('goes on with nothing for a code of the event before sent late', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');
      const giving = email.give();
      const code = await request('voter-code');

      eventId.set('m8Qz2');
      code.flush(sent);

      await expect(giving).resolves.toBeNull();
    });

    it('takes nothing of an email of the event before confirmed late', async () => {
      const email = await voterEmail();
      const confirming = email.confirm(evas, '482915');
      const confirmation = await request('voter-email');

      eventId.set('m8Qz2');
      confirmation.flush({ vote: evasVote });
      await confirming;

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });

    it('takes nothing of a vote of the event before read late', async () => {
      const email = await refusedAsVoted();
      const reading = email.findVote();
      await settle();
      const read = httpTesting.expectOne(`${event}/participations/mine`);

      eventId.set('m8Qz2');
      read.flush(evasVote);
      await reading;

      expect(email.vote()).toBeNull();
    });

    it('says nothing of a code of the event before that failed late', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');
      const giving = email.give();
      const code = await request('voter-code');

      eventId.set('m8Qz2');
      refuse(code, 409, votingClosed);

      await expect(giving).rejects.toMatchObject({ status: 409 });
      expect(email.failure()).toBeNull();
    });
  });
});
