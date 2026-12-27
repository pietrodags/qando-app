import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { type WritableSignal, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MyVote, SignedInAccount } from '@qando/contracts';
import { Session } from '../../core/auth/session';
import { VoterEmail } from './voter-email';

const event = '/api/public/events/k3Jd9';
const evasVote: MyVote = { name: 'Eva', votes: { a: 'unavailable', b: 'available' } };
const ana: SignedInAccount = { email: 'ana@example.com', name: 'Ana' };
const sent = { sent: true, resendAfterSeconds: 30 };

const taken = {
  error: { code: 'VALIDATION_FAILED', message: 'taken', details: [{ code: 'VOTE_TOKEN_TAKEN' }] },
};
const wrongCode = {
  error: { code: 'WRONG_CODE', message: 'wrong', details: [], attemptsLeft: 4 },
};
const unauthenticated = {
  error: { code: 'UNAUTHENTICATED', message: 'no session', details: [] },
};
const rateLimited = { error: { code: 'RATE_LIMITED', message: 'Too many', details: [] } };
const votingClosed = { error: { code: 'VOTING_CLOSED', message: 'closed', details: [] } };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('VoterEmail', () => {
  let httpTesting: HttpTestingController;
  let eventId: WritableSignal<string>;
  let browserVote: WritableSignal<MyVote | null>;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    eventId = signal('k3Jd9');
    browserVote = signal<MyVote | null>(null);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  async function voterEmail(
    account: SignedInAccount | null = null,
    asked: string | null = null,
  ): Promise<VoterEmail> {
    const email = TestBed.runInInjectionContext(
      () =>
        new VoterEmail(
          eventId,
          browserVote,
          computed(() => (eventId() === 'k3Jd9' ? asked : null)),
        ),
    );
    httpTesting.expectOne('/api/auth/session').flush(account);
    await settle();
    return email;
  }

  async function request(path: 'voter-code' | 'voter-email'): Promise<TestRequest> {
    await settle();
    return httpTesting.expectOne(`${event}/${path}`);
  }

  function refuse(refused: TestRequest, status: number, body: object, headers = {}): void {
    refused.flush(body, { status, statusText: 'Refused', headers });
  }

  /** The email typed and confirmed with its code. */
  async function confirmed(email: VoterEmail, vote: MyVote | null = null): Promise<void> {
    email.type('eva@example.com');
    const confirming = email.confirm('eva@example.com', '482915');
    (await request('voter-email')).flush({ vote });
    await confirming;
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

    it('keeps the field, and what is typed in it, when somebody signs in in another tab', async () => {
      const email = await voterEmail();
      email.type('eva@exa');

      const signingIn = TestBed.inject(Session).refresh();
      httpTesting.expectOne('/api/auth/session').flush(ana);
      await signingIn;

      expect(email.shown()).toEqual({ kind: 'field', email: 'eva@exa' });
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

      const confirming = email.confirm('eva@example.com', '482915');
      const confirmation = await request('voter-email');
      expect(confirmation.request.body).toEqual({ email: 'eva@example.com', code: '482915' });
      confirmation.flush({ vote: null });

      await expect(confirming).resolves.toBe('ready');
      expect(email.shown()).toEqual({ kind: 'read', email: 'eva@example.com', confirmed: true });
      expect(email.vote()).toBeNull();
      await expect(email.give()).resolves.toEqual({ kind: 'ready' });
    });

    it('finds the vote the email has, which the voter is to see before going on', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');

      const confirming = email.confirm('eva@example.com', '482915');
      (await request('voter-email')).flush({ vote: evasVote });

      await expect(confirming).resolves.toBe('found');
      expect(email.vote()).toEqual(evasVote);
      await expect(email.give()).resolves.toEqual({ kind: 'ready' });
    });

    it('stays asked when the code is wrong', async () => {
      const email = await voterEmail();
      email.type('eva@example.com');

      const confirming = email.confirm('eva@example.com', '111111');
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
    it('is read, not confirmed yet', async () => {
      const email = await voterEmail(ana);

      expect(email.shown()).toEqual({ kind: 'read', email: 'ana@example.com', confirmed: false });
      expect(email.vote()).toBeNull();
    });

    it('is confirmed by the session, with no code', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      const confirmation = await request('voter-email');
      expect(confirmation.request.body).toEqual({ email: 'ana@example.com' });
      confirmation.flush({ vote: null });

      await expect(giving).resolves.toEqual({ kind: 'ready' });
      expect(email.shown()).toEqual({ kind: 'read', email: 'ana@example.com', confirmed: true });
    });

    it('finds the vote sent from another device', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      (await request('voter-email')).flush({ vote: evasVote });

      await expect(giving).resolves.toEqual({ kind: 'found' });
      expect(email.vote()).toEqual(evasVote);
    });

    it('is confirmed by the session too when it is typed', async () => {
      const email = await voterEmail(ana);
      email.type('Ana@example.com');

      const giving = email.give();
      const confirmation = await request('voter-email');
      expect(confirmation.request.body).toEqual({ email: 'ana@example.com' });
      confirmation.flush({ vote: null });

      await expect(giving).resolves.toEqual({ kind: 'ready' });
    });

    it('is sent a code when the session has ended', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      refuse(await request('voter-email'), 401, unauthenticated);
      (await request('voter-code')).flush(sent);

      await expect(giving).resolves.toEqual({
        kind: 'codeSent',
        email: 'ana@example.com',
        resendAfterSeconds: 30,
      });
    });

    it('is sent no code when the session could not be asked, and says so', async () => {
      const email = await voterEmail(ana);

      const giving = email.give();
      refuse(await request('voter-email'), 500, {});

      await expect(giving).rejects.toMatchObject({ status: 500 });
      expect(email.failure()).toEqual({ of: 'confirmation', failure: { kind: 'failed' } });
    });

    it('is asked in a field for another one, confirmed with a code', async () => {
      const email = await voterEmail(ana);

      email.ask();
      expect(email.shown()).toEqual({ kind: 'field', email: '' });

      email.type('eva@example.com');
      const giving = email.give();
      (await request('voter-code')).flush(sent);
      await expect(giving).resolves.toMatchObject({ kind: 'codeSent' });
    });

    it('goes with the session, ended in another tab', async () => {
      const email = await voterEmail(ana);

      const signingOut = TestBed.inject(Session).signOut();
      httpTesting.expectOne('/api/auth/sign-out').flush({ signedOut: true });
      await signingOut;

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
    });
  });

  describe('when this browser holds a vote', () => {
    it('is not asked: the vote stands', async () => {
      browserVote.set(evasVote);
      const email = await voterEmail(ana);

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
    const email = await voterEmail(ana);

    email.ask('ana@example.com');

    expect(email.shown()).toEqual({ kind: 'field', email: 'ana@example.com' });
  });

  it('is in its field from the start when it was asked already, whatever is known here', async () => {
    browserVote.set(evasVote);
    const email = await voterEmail(ana, 'luis@example.com');

    expect(email.shown()).toEqual({ kind: 'field', email: 'luis@example.com' });
    expect(email.vote()).toBeNull();
  });

  describe('that voted from another device since it was confirmed', () => {
    it('finds that vote', async () => {
      const email = await voterEmail();
      await confirmed(email);

      const reading = email.findVote();
      await settle();
      httpTesting.expectOne(`${event}/participations/mine`).flush(evasVote);

      await expect(reading).resolves.toBe(true);
      expect(email.vote()).toEqual(evasVote);
      expect(email.shown()).toEqual({ kind: 'read', email: 'eva@example.com', confirmed: true });
    });

    it('is asked again when the vote cannot be read, for it to be seen before it is replaced', async () => {
      const email = await voterEmail();
      await confirmed(email);

      const reading = email.findVote();
      await settle();
      refuse(httpTesting.expectOne(`${event}/participations/mine`), 500, {});

      await expect(reading).resolves.toBe(false);
      expect(email.shown()).toEqual({ kind: 'field', email: 'eva@example.com' });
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
      const confirming = email.confirm('eva@example.com', '482915');
      const confirmation = await request('voter-email');

      eventId.set('m8Qz2');
      confirmation.flush({ vote: evasVote });
      await confirming;

      expect(email.shown()).toEqual({ kind: 'field', email: '' });
      expect(email.vote()).toBeNull();
    });

    it('takes nothing of a vote of the event before read late', async () => {
      const email = await voterEmail();
      await confirmed(email);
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

  it('confirms the email for a new token when the browser’s has confirmed another', async () => {
    localStorage.setItem('qando.voteToken.k3Jd9', 'heldheldheldheldheldhe');
    const email = await voterEmail(ana);

    const giving = email.give();
    refuse(await request('voter-email'), 400, taken);
    (await request('voter-email')).flush({ vote: null });

    await expect(giving).resolves.toEqual({ kind: 'ready' });
  });
});
