import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { CastVoteBody, MyVote } from '@qando/contracts/public-events';
import { type EmailVote, MyVotes } from './my-votes';

const vote: CastVoteBody = { name: 'Eva', votes: { a: 'available', b: 'preferred' } };
const earlier: MyVote = { name: 'Eva', votes: { a: 'unavailable', b: 'available' } };
const participationId = '6f1c2a0e-0000-4000-8000-0000000000aa';
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const HELD = 'heldheldheldheldheldhe';
const EVAS = 'evasevasevasevasevasev';
const event = '/api/public/events/k3Jd9';
const storageKey = 'qando.voteToken.k3Jd9';

const taken = {
  error: { code: 'VALIDATION_FAILED', message: 'taken', details: [{ code: 'VOTE_TOKEN_TAKEN' }] },
};
const forbidden = { error: { code: 'FORBIDDEN', message: 'no vote', details: [] } };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('MyVotes, in an event that asks for the email', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  function myVotes(): MyVotes {
    return TestBed.runInInjectionContext(() => new MyVotes());
  }

  async function confirmation(): Promise<TestRequest> {
    await settle();
    return httpTesting.expectOne(`${event}/voter-email`);
  }

  function tokenOf({ request }: TestRequest): string {
    return request.headers.get('x-vote-token') ?? '';
  }

  async function confirm(of: EmailVote, found: MyVote | null = null, code?: string) {
    const confirming = of.confirm(code);
    const request = await confirmation();
    request.flush({ vote: found });
    await expect(confirming).resolves.toEqual(found);
    return tokenOf(request);
  }

  async function cast(of: EmailVote): Promise<{ token: string; updated: boolean }> {
    const sent = of.cast(vote);
    await settle();
    const request = httpTesting.expectOne(`${event}/participations`);
    request.flush({ participationId }, { status: 201, statusText: 'Created' });
    const { updated } = await sent;
    return { token: tokenOf(request), updated };
  }

  async function edit(of: EmailVote): Promise<{ token: string; updated: boolean }> {
    const sent = of.cast(vote);
    await settle();
    const request = httpTesting.expectOne(`${event}/participations/mine`);
    expect([request.request.method, request.request.body]).toEqual(['PUT', vote]);
    request.flush(vote);
    const { updated } = await sent;
    return { token: tokenOf(request), updated };
  }

  async function open(votes: MyVotes, found: MyVote | null): Promise<void> {
    localStorage.setItem(storageKey, HELD);
    const reading = votes.stored('k3Jd9');
    await answerRead(HELD, found);
    await reading;
  }

  async function answerRead(token: string, found: MyVote | null | 'failed'): Promise<void> {
    await settle();
    const read = httpTesting.expectOne(`${event}/participations/mine`);
    expect([read.request.method, tokenOf(read)]).toEqual(['GET', token]);
    if (found === 'failed') read.flush({}, { status: 500, statusText: 'Failed' });
    else if (found) read.flush(found);
    else read.flush(forbidden, { status: 403, statusText: 'Forbidden' });
  }

  async function expectStored(votes: MyVotes, token: string): Promise<void> {
    const reading = votes.stored('k3Jd9');
    await answerRead(token, earlier);
    await expect(reading).resolves.toEqual({ kind: 'voted', vote: earlier });
  }

  function takenOutElsewhere(eventId = 'k3Jd9'): void {
    localStorage.clear();
    sessionStorage.clear();
    const key = `qando.voteToken.${eventId}`;
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }));
  }

  it.each<[string, (votes: MyVotes) => EmailVote, string | undefined]>([
    ['by its code', (votes) => votes.byCode('k3Jd9', 'eva@example.com', EVAS), '482915'],
    ['by the session', (votes) => votes.bySession('k3Jd9', 'ana@example.com'), undefined],
  ])('reads the vote another device has sent since, confirmed %s', async (_case, of, code) => {
    const emails = of(myVotes());
    const token = await confirm(emails, null, code);

    for (const found of [null, earlier]) {
      const reading = emails.read();
      await answerRead(token, found);
      await expect(reading).resolves.toEqual(found);
    }

    await expect(edit(emails)).resolves.toEqual({ token, updated: true });
  });

  it('casts a first vote once read that there is none yet', async () => {
    const evas = myVotes().byCode('k3Jd9', 'eva@example.com', EVAS);
    await confirm(evas, null, '482915');
    const reading = evas.read();
    await answerRead(EVAS, null);
    await reading;

    void evas.cast(vote);
    await settle();

    const sent = httpTesting.expectOne(`${event}/participations`);
    expect(sent.request.method).toBe('POST');
  });

  describe('confirmed by its code', () => {
    const eva = 'eva@example.com';

    it('is confirmed for the token it is given, whatever the browser holds', async () => {
      const votes = myVotes();
      await open(votes, earlier);

      const confirming = votes.byCode('k3Jd9', eva, EVAS).confirm('482915');
      const request = await confirmation();
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ email: eva, code: '482915' });
      expect(tokenOf(request)).toBe(EVAS);
      request.flush({ vote: null });

      await expect(confirming).resolves.toBeNull();
    });

    it('leaves the browser what it holds until it has a vote', async () => {
      const votes = myVotes();
      await open(votes, earlier);

      await confirm(votes.byCode('k3Jd9', eva, EVAS), null, '482915');

      expect(localStorage.getItem(storageKey)).toBe(HELD);
      const reading = votes.stored('k3Jd9');
      const read = httpTesting.expectOne(`${event}/participations/mine`);
      expect(tokenOf(read)).toBe(HELD);
      read.flush(earlier);
      await reading;
    });

    it('gives the browser its token as its vote is found, which the next send replaces', async () => {
      const evas = myVotes().byCode('k3Jd9', eva, EVAS);

      const token = await confirm(evas, earlier, '482915');

      expect(localStorage.getItem(storageKey)).toBe(token);
      await expect(edit(evas)).resolves.toEqual({ token, updated: true });
    });

    it('gives the browser its token as its vote is sent, before the answer that may be lost', async () => {
      const evas = myVotes().byCode('k3Jd9', eva, EVAS);
      const token = await confirm(evas, null, '482915');

      const sent = evas.cast(vote);
      await settle();
      const request = httpTesting.expectOne(`${event}/participations`);
      expect(localStorage.getItem(storageKey)).toBe(token);
      request.error(new ProgressEvent('error'));

      await expect(sent).rejects.toBeDefined();
    });

    it('casts its first vote in one request, and edits it from then on', async () => {
      const evas = myVotes().byCode('k3Jd9', eva, EVAS);
      const token = await confirm(evas, null, '482915');

      await expect(cast(evas)).resolves.toEqual({ token, updated: false });
      await expect(edit(evas)).resolves.toEqual({ token, updated: true });
    });

    it('replaces no vote that another device sent meanwhile', async () => {
      const evas = myVotes().byCode('k3Jd9', eva, EVAS);
      await confirm(evas, null, '482915');

      for (const status of [500, 409]) {
        const sent = evas.cast(vote);
        await settle();
        const request = httpTesting.expectOne(`${event}/participations`);
        expect(request.request.method).toBe('POST');
        request.flush({}, { status, statusText: 'No' });
        await expect(sent).rejects.toMatchObject({ status });
      }
    });

    it('edits the vote of its own token, whose answer was lost', async () => {
      const evas = myVotes().byCode('k3Jd9', eva, EVAS);
      const token = await confirm(evas, null, '482915');

      const sent = evas.cast(vote);
      await settle();
      httpTesting.expectOne(`${event}/participations`).flush({ participationId, repeated: true });
      await settle();
      const request = httpTesting.expectOne(`${event}/participations/mine`);
      expect([request.request.method, request.request.body]).toEqual(['PUT', vote]);
      expect(tokenOf(request)).toBe(token);
      request.flush(vote);

      await expect(sent).resolves.toMatchObject({ updated: false });
    });

    it('leaves a private link that holds no vote behind', async () => {
      const votes = myVotes();
      votes.claim('k3Jd9', 'linklinklinklinklinkli');
      const reading = votes.stored('k3Jd9');
      httpTesting
        .expectOne(`${event}/participations/mine`)
        .flush(forbidden, { status: 403, statusText: 'Forbidden' });
      await expect(reading).resolves.toEqual({ kind: 'unknownLink' });

      const evas = votes.byCode('k3Jd9', eva, EVAS);
      const token = await confirm(evas, null, '482915');
      await cast(evas);

      const again = votes.stored('k3Jd9');
      const read = httpTesting.expectOne(`${event}/participations/mine`);
      expect(tokenOf(read)).toBe(token);
      read.flush(earlier);
      await expect(again).resolves.toEqual({ kind: 'voted', vote: earlier });
    });
  });

  describe('of the account signed in', () => {
    const ana = 'ana@example.com';

    it.each([
      ['the vote it has', earlier, { kind: 'voted', vote: earlier }],
      ['no vote', null, { kind: 'none' }],
    ])('reads %s', async (_case, found, read) => {
      const reading = myVotes().ofAccount('k3Jd9', ana);
      httpTesting.expectOne(`${event}/account-vote`).flush({ email: ana, vote: found });

      await expect(reading).resolves.toEqual(read);
    });

    it('takes no vote of another account, signed in since the page was opened', async () => {
      const reading = myVotes().ofAccount('k3Jd9', ana);
      httpTesting
        .expectOne(`${event}/account-vote`)
        .flush({ email: 'luis@example.com', vote: earlier });

      await expect(reading).resolves.toEqual({ kind: 'unread' });
    });

    it('says that there may be a vote when it cannot be read', async () => {
      const reading = myVotes().ofAccount('k3Jd9', ana);
      httpTesting
        .expectOne(`${event}/account-vote`)
        .flush({}, { status: 500, statusText: 'Failed' });

      await expect(reading).resolves.toEqual({ kind: 'unread' });
    });

    it('votes with a token of its own, which the browser does not keep', async () => {
      const anas = myVotes().bySession('k3Jd9', ana);
      const confirming = anas.confirm();
      const request = await confirmation();
      expect(request.request.body).toEqual({ email: ana });
      expect(tokenOf(request)).toMatch(TOKEN);
      request.flush({ vote: null });
      await confirming;

      await expect(cast(anas)).resolves.toEqual({ token: tokenOf(request), updated: false });

      expect(localStorage).toHaveLength(0);
    });

    it('replaces the vote it was told of', async () => {
      const anas = myVotes().bySession('k3Jd9', ana);
      const token = await confirm(anas, earlier);

      await expect(edit(anas)).resolves.toEqual({ token, updated: true });
    });

    async function leftAlone(votes: MyVotes, anas: EmailVote, confirming: Promise<MyVote | null>) {
      const first = await confirmation();
      expect(tokenOf(first)).toBe(HELD);
      first.flush(taken, { status: 400, statusText: 'Bad Request' });
      const second = await confirmation();
      expect(second.request.body).toEqual({ email: ana });
      second.flush({ vote: null });
      await expect(confirming).resolves.toBeNull();
      expect(tokenOf(second)).toMatch(TOKEN);
      expect(tokenOf(second)).not.toBe(HELD);
      await expect(cast(anas)).resolves.toEqual({ token: tokenOf(second), updated: false });

      expect(localStorage.getItem(storageKey)).toBe(HELD);
      await expectStored(votes, HELD);
    }

    it('leaves alone the vote that the browser holds of somebody else', async () => {
      const votes = myVotes();
      await open(votes, earlier);
      const anas = votes.bySession('k3Jd9', ana);

      await leftAlone(votes, anas, anas.confirm());
    });

    it('leaves alone the one that another tab has stored since', async () => {
      const votes = myVotes();
      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
      localStorage.setItem(storageKey, HELD);
      const anas = votes.bySession('k3Jd9', ana);

      const confirming = anas.confirm();
      await answerRead(HELD, earlier);

      await leftAlone(votes, anas, confirming);
    });

    it('is not confirmed while the vote that the browser holds cannot be read', async () => {
      const votes = myVotes();
      localStorage.setItem(storageKey, HELD);
      const reading = votes.stored('k3Jd9');
      await answerRead(HELD, 'failed');
      await expect(reading).resolves.toMatchObject({ kind: 'unread' });
      const anas = votes.bySession('k3Jd9', ana);

      const refused = anas.confirm();
      await answerRead(HELD, 'failed');
      await expect(refused).rejects.toMatchObject({ status: 500 });
      expect(localStorage.getItem(storageKey)).toBe(HELD);

      const confirming = anas.confirm();
      await answerRead(HELD, earlier);
      await leftAlone(votes, anas, confirming);
    });

    async function confirmOwn(anas: EmailVote): Promise<string> {
      const confirming = anas.confirm();
      const own = await confirmation();
      expect(tokenOf(own)).toBe(HELD);
      own.flush({ vote: earlier });
      const request = await confirmation();
      request.flush({ vote: earlier });
      await expect(confirming).resolves.toEqual(earlier);
      return tokenOf(request);
    }

    it('takes from the browser the vote it had sent with a code, as it sends it again', async () => {
      const votes = myVotes();
      await open(votes, earlier);
      const anas = votes.bySession('k3Jd9', ana);
      const token = await confirmOwn(anas);
      expect(token).not.toBe(HELD);
      expect(localStorage.getItem(storageKey)).toBe(HELD);

      await expect(edit(anas)).resolves.toEqual({ token, updated: true });

      expect(localStorage).toHaveLength(0);
      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
    });

    it('takes from the browser the one that another tab has stored since, over that of somebody else', async () => {
      const votes = myVotes();
      await open(votes, earlier);
      localStorage.setItem(storageKey, EVAS);
      const anas = votes.bySession('k3Jd9', ana);

      const confirming = anas.confirm();
      const others = await confirmation();
      expect(tokenOf(others)).toBe(HELD);
      others.flush(taken, { status: 400, statusText: 'Bad Request' });
      await answerRead(EVAS, earlier);
      const own = await confirmation();
      expect(tokenOf(own)).toBe(EVAS);
      own.flush({ vote: earlier });
      (await confirmation()).flush({ vote: earlier });
      await confirming;
      await edit(anas);

      expect(localStorage).toHaveLength(0);
      await expectStored(votes, HELD);
    });

    it('takes from the browser a token with no vote, which its email may have confirmed', async () => {
      const votes = myVotes();
      await open(votes, null);

      const confirming = votes.bySession('k3Jd9', ana).confirm();
      await answerRead(HELD, null);
      const request = await confirmation();
      expect(tokenOf(request)).not.toBe(HELD);
      request.flush({ vote: null });
      await confirming;

      expect(localStorage).toHaveLength(0);
      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
    });

    it('leaves the token that another tab has stored meanwhile', async () => {
      const votes = myVotes();
      await open(votes, earlier);
      const anas = votes.bySession('k3Jd9', ana);
      await confirmOwn(anas);
      localStorage.setItem(storageKey, 'other-tab-token-000000');

      await edit(anas);

      expect(localStorage.getItem(storageKey)).toBe('other-tab-token-000000');
    });

    it('forgets the vote that another tab has taken from the browser', async () => {
      const votes = myVotes();
      await open(votes, earlier);

      takenOutElsewhere();

      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
    });

    it.each<[string, () => void]>([
      [
        'takes out the vote of another event',
        () => {
          takenOutElsewhere('m8Qz2');
        },
      ],
      [
        'stores another vote',
        () => {
          const [key, newValue] = [storageKey, EVAS];
          window.dispatchEvent(new StorageEvent('storage', { key, oldValue: HELD, newValue }));
        },
      ],
    ])('goes on with its vote when another tab %s', async (_case, elsewhere) => {
      const votes = myVotes();
      await open(votes, earlier);

      elsewhere();

      const sent = votes.cast('k3Jd9', vote);
      await settle();
      const request = httpTesting.expectOne(`${event}/participations/mine`);
      expect(tokenOf(request)).toBe(HELD);
      request.flush(vote);
      await sent;
    });

    it('is, as the event is opened again, the vote that another tab has stored since', async () => {
      const votes = myVotes();
      await open(votes, earlier);

      localStorage.setItem(storageKey, EVAS);

      await expectStored(votes, EVAS);
    });

    it('is not confirmed when the API fails', async () => {
      const refused = myVotes().bySession('k3Jd9', ana).confirm();
      (await confirmation()).flush({}, { status: 500, statusText: 'Failed' });

      await expect(refused).rejects.toMatchObject({ status: 500 });
    });
  });
});
