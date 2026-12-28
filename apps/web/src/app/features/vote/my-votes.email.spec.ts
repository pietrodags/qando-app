import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  type TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { CastVoteBody, MyVote } from '@qando/contracts';
import { MyVotes } from './my-votes';

const vote: CastVoteBody = { name: 'Eva', votes: { a: 'available', b: 'preferred' } };
const earlier: MyVote = { name: 'Eva', votes: { a: 'unavailable', b: 'available' } };
const participationId = '6f1c2a0e-0000-4000-8000-0000000000aa';
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const HELD = 'heldheldheldheldheldhe';
const event = '/api/public/events/k3Jd9';
const storageKey = 'qando.voteToken.k3Jd9';

const forbidden = { error: { code: 'FORBIDDEN', message: 'no vote', details: [] } };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('MyVotes, in an event that asks for the email', () => {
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

  async function confirmed(votes: MyVotes, found: MyVote | null = null): Promise<string> {
    const confirming = votes.confirmEmail('k3Jd9', 'eva@example.com', '482915');
    const request = await confirmation();
    request.flush({ vote: found });
    await confirming;
    return tokenOf(request);
  }

  async function castAlone(
    votes: MyVotes,
    email = 'eva@example.com',
  ): Promise<{ token: string; updated: boolean }> {
    const sent = votes.cast('k3Jd9', vote, { email, by: 'code' });
    await settle();
    const cast = httpTesting.expectOne(`${event}/participations`);
    cast.flush({ participationId }, { status: 201, statusText: 'Created' });
    const { updated } = await sent;
    return { token: tokenOf(cast), updated };
  }

  it('confirms the email with its code for a new token', async () => {
    const confirming = myVotes().confirmEmail('k3Jd9', 'eva@example.com', '482915');

    const request = await confirmation();
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ email: 'eva@example.com', code: '482915' });
    expect(tokenOf(request)).toMatch(TOKEN);
    request.flush({ vote: null });

    await expect(confirming).resolves.toBeNull();
  });

  describe('until the email has a vote', () => {
    beforeEach(() => {
      localStorage.setItem(storageKey, HELD);
    });

    it('leaves the browser what it holds, as its account may vote signed in next', async () => {
      const votes = myVotes();
      await confirmed(votes);

      expect(localStorage.getItem(storageKey)).toBe(HELD);
      const reading = votes.stored('k3Jd9');
      const read = httpTesting.expectOne(`${event}/participations/mine`);
      expect(tokenOf(read)).toBe(HELD);
      read.flush(earlier);
      await reading;
    });

    it('takes the token as the vote is sent, before the answer that may be lost', async () => {
      const votes = myVotes();
      const token = await confirmed(votes);

      const sent = votes.cast('k3Jd9', vote, { email: 'eva@example.com', by: 'code' });
      await settle();
      const cast = httpTesting.expectOne(`${event}/participations`);
      expect(localStorage.getItem(storageKey)).toBe(token);
      cast.error(new ProgressEvent('error'));

      await expect(sent).rejects.toBeDefined();
    });

    it('takes the token as the vote is found', async () => {
      const token = await confirmed(myVotes(), earlier);

      expect(localStorage.getItem(storageKey)).toBe(token);
    });
  });

  it('casts the first vote of the email in one request, with the token confirmed', async () => {
    const votes = myVotes();
    const token = await confirmed(votes);

    await expect(castAlone(votes)).resolves.toEqual({ token, updated: false });
  });

  it('edits the vote when it is sent again', async () => {
    const votes = myVotes();
    const token = await confirmed(votes);
    await castAlone(votes);

    const sent = votes.cast('k3Jd9', vote, { email: 'eva@example.com', by: 'code' });
    await settle();
    const edit = httpTesting.expectOne(`${event}/participations/mine`);
    expect(edit.request.method).toBe('PUT');
    expect(tokenOf(edit)).toBe(token);
    edit.flush(vote);
    await sent;
  });

  describe('when a send before may have stored a vote', () => {
    async function castRefused(votes: MyVotes, status: number, code: string): Promise<void> {
      const sent = votes.cast('k3Jd9', vote, { email: 'eva@example.com', by: 'code' });
      await settle();
      const cast = httpTesting.expectOne(`${event}/participations`);
      expect(cast.request.method).toBe('POST');
      cast.flush({ error: { code, message: 'No.', details: [] } }, { status, statusText: 'No' });
      await expect(sent).rejects.toMatchObject({ status });
    }

    it('replaces no vote that another device sent meanwhile', async () => {
      const votes = myVotes();
      await confirmed(votes);
      await castRefused(votes, 500, 'INTERNAL');

      await castRefused(votes, 409, 'ALREADY_VOTED');
    });

    it('edits the one of its own token, whose answer was lost', async () => {
      const votes = myVotes();
      const token = await confirmed(votes);

      const sent = votes.cast('k3Jd9', vote, { email: 'eva@example.com', by: 'code' });
      await settle();
      httpTesting.expectOne(`${event}/participations`).flush({ participationId, repeated: true });
      await settle();
      const edit = httpTesting.expectOne(`${event}/participations/mine`);
      expect(edit.request.method).toBe('PUT');
      expect(edit.request.body).toEqual(vote);
      expect(tokenOf(edit)).toBe(token);
      edit.flush(vote);

      await expect(sent).resolves.toMatchObject({ updated: false });
    });
  });

  it('answers the vote the email has, which the next send replaces', async () => {
    const votes = myVotes();
    const confirming = votes.confirmEmail('k3Jd9', 'eva@example.com', '482915');
    (await confirmation()).flush({ vote: earlier });
    await expect(confirming).resolves.toEqual(earlier);

    const sent = votes.cast('k3Jd9', vote, { email: 'eva@example.com', by: 'code' });
    await settle();
    const edit = httpTesting.expectOne(`${event}/participations/mine`);
    expect(edit.request.method).toBe('PUT');
    edit.flush(vote);

    await expect(sent).resolves.toMatchObject({ updated: true });
  });

  it('sends the same token when the voter tries again after a lost answer', async () => {
    const votes = myVotes();
    const lost = votes.confirmEmail('k3Jd9', 'eva@example.com', '482915');
    const first = await confirmation();
    first.error(new ProgressEvent('error'));
    await expect(lost).rejects.toBeDefined();

    await expect(confirmed(votes)).resolves.toBe(tokenOf(first));
  });

  it('has another token for each email, with no vote known of it', async () => {
    const votes = myVotes();
    const evas = await confirmed(votes, earlier);

    const confirming = votes.confirmEmail('k3Jd9', 'luis@example.com', '482915');
    const luis = await confirmation();
    luis.flush({ vote: null });
    await confirming;

    expect(tokenOf(luis)).not.toBe(evas);
    await expect(castAlone(votes, 'luis@example.com')).resolves.toEqual({
      token: tokenOf(luis),
      updated: false,
    });
  });

  describe('for the account signed in', () => {
    const ana = 'ana@example.com';

    async function bySession(votes: MyVotes, found: MyVote | null = null): Promise<string> {
      const confirming = votes.confirmBySession('k3Jd9', ana);
      const request = await confirmation();
      expect(request.request.body).toEqual({ email: ana });
      request.flush({ vote: found });
      await expect(confirming).resolves.toEqual(found);
      return tokenOf(request);
    }

    async function castAs(votes: MyVotes, email: string): Promise<TestRequest> {
      const sent = votes.cast('k3Jd9', vote, { email, by: 'session' });
      await settle();
      const cast = httpTesting.expectOne(`${event}/participations`);
      cast.flush({ participationId }, { status: 201, statusText: 'Created' });
      await sent;
      return cast;
    }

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
      const votes = myVotes();
      const token = await bySession(votes);
      expect(token).toMatch(TOKEN);

      expect(tokenOf(await castAs(votes, ana))).toBe(token);

      expect(localStorage).toHaveLength(0);
    });

    it('leaves alone the vote that the browser holds of somebody else', async () => {
      localStorage.setItem(storageKey, HELD);
      const votes = myVotes();

      const token = await bySession(votes);
      await castAs(votes, ana);

      expect(token).not.toBe(HELD);
      expect(localStorage.getItem(storageKey)).toBe(HELD);
      const reading = votes.stored('k3Jd9');
      const read = httpTesting.expectOne(`${event}/participations/mine`);
      expect(tokenOf(read)).toBe(HELD);
      read.flush(earlier);
      await expect(reading).resolves.toEqual({ kind: 'voted', vote: earlier });
    });

    it('sends the same token when it tries again after a lost answer', async () => {
      const votes = myVotes();
      const lost = votes.confirmBySession('k3Jd9', ana);
      const first = await confirmation();
      first.error(new ProgressEvent('error'));
      await expect(lost).rejects.toBeDefined();

      await expect(bySession(votes)).resolves.toBe(tokenOf(first));
    });

    it('replaces the vote it was told of', async () => {
      const votes = myVotes();
      const token = await bySession(votes, earlier);

      const sent = votes.cast('k3Jd9', vote, { email: ana, by: 'session' });
      await settle();
      const edit = httpTesting.expectOne(`${event}/participations/mine`);
      expect([edit.request.method, tokenOf(edit)]).toEqual(['PUT', token]);
      edit.flush(vote);

      await expect(sent).resolves.toMatchObject({ updated: true });
    });

    it('has a token apart from the one its code confirms, which the browser keeps', async () => {
      const votes = myVotes();
      const bySessions = await bySession(votes);

      const confirming = votes.confirmEmail('k3Jd9', ana, '482915');
      const byCode = await confirmation();
      byCode.flush({ vote: null });
      await confirming;

      expect(tokenOf(byCode)).not.toBe(bySessions);
    });

    it('has another token for each account', async () => {
      const votes = myVotes();
      const anas = await bySession(votes);

      const confirming = votes.confirmBySession('k3Jd9', 'luis@example.com');
      const luis = await confirmation();
      luis.flush({ vote: null });
      await confirming;

      expect(tokenOf(luis)).not.toBe(anas);
    });
  });

  it('leaves a private link that holds no vote behind: the email tells whose vote it is', async () => {
    const votes = myVotes();
    votes.claim('k3Jd9', 'linklinklinklinklinkli');
    const reading = votes.stored('k3Jd9');
    httpTesting
      .expectOne(`${event}/participations/mine`)
      .flush(forbidden, { status: 403, statusText: 'Forbidden' });
    await expect(reading).resolves.toEqual({ kind: 'unknownLink' });

    const token = await confirmed(votes);

    await expect(castAlone(votes)).resolves.toEqual({ token, updated: false });
  });
});
