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

const taken = {
  error: { code: 'VALIDATION_FAILED', message: 'taken', details: [{ code: 'VOTE_TOKEN_TAKEN' }] },
};
const wrongCode = {
  error: { code: 'WRONG_CODE', message: 'wrong', details: [], attemptsLeft: 4 },
};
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

  function refuse(request: TestRequest, body: object): void {
    request.flush(body, { status: 400, statusText: 'Bad Request' });
  }

  async function confirmed(votes: MyVotes, found: MyVote | null = null): Promise<string> {
    const confirming = votes.confirmEmail('k3Jd9', 'eva@example.com', '482915');
    const request = await confirmation();
    request.flush({ vote: found });
    await confirming;
    return tokenOf(request);
  }

  /** The `PUT` is for the vote another tab may have sent with the token, which the cast keeps. */
  async function castThenEdited(votes: MyVotes): Promise<{ token: string; updated: boolean }> {
    const sent = votes.cast('k3Jd9', vote);
    await settle();
    const cast = httpTesting.expectOne(`${event}/participations`);
    cast.flush({ participationId }, { status: 201, statusText: 'Created' });
    await settle();
    const edit = httpTesting.expectOne(`${event}/participations/mine`);
    expect(edit.request.method).toBe('PUT');
    expect(edit.request.body).toEqual(vote);
    expect(tokenOf(edit)).toBe(tokenOf(cast));
    edit.flush(vote);
    const { updated } = await sent;
    return { token: tokenOf(cast), updated };
  }

  it('confirms the email with its code for a new token, which the browser then holds', async () => {
    const confirming = myVotes().confirmEmail('k3Jd9', 'eva@example.com', '482915');

    const request = await confirmation();
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ email: 'eva@example.com', code: '482915' });
    expect(tokenOf(request)).toMatch(TOKEN);
    request.flush({ vote: null });

    await expect(confirming).resolves.toBeNull();
    expect(localStorage.getItem(storageKey)).toBe(tokenOf(request));
  });

  it('casts the first vote of the email with the token confirmed, whose answers stand', async () => {
    const votes = myVotes();
    const token = await confirmed(votes);

    await expect(castThenEdited(votes)).resolves.toEqual({ token, updated: false });
  });

  it('edits the vote when it is sent again', async () => {
    const votes = myVotes();
    const token = await confirmed(votes);
    await castThenEdited(votes);

    const sent = votes.cast('k3Jd9', vote);
    await settle();
    const edit = httpTesting.expectOne(`${event}/participations/mine`);
    expect(edit.request.method).toBe('PUT');
    expect(tokenOf(edit)).toBe(token);
    edit.flush(vote);
    await sent;
  });

  describe('when a send before may have stored a vote', () => {
    async function castRefused(votes: MyVotes, status: number, code: string): Promise<void> {
      const sent = votes.cast('k3Jd9', vote);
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

    it('nor after a reload, with the same token confirmed again', async () => {
      await confirmed(myVotes());
      const reloaded = myVotes();
      const stored = reloaded.stored('k3Jd9');
      httpTesting
        .expectOne(`${event}/participations/mine`)
        .flush({}, { status: 403, statusText: 'Forbidden' });
      await expect(stored).resolves.toEqual({ kind: 'none' });
      await confirmed(reloaded);

      await castRefused(reloaded, 409, 'ALREADY_VOTED');
    });

    it('edits its own, whose answer was lost', async () => {
      const votes = myVotes();
      const token = await confirmed(votes);
      await castRefused(votes, 500, 'INTERNAL');

      const sent = votes.cast('k3Jd9', vote);
      await settle();
      httpTesting.expectOne(`${event}/participations`).flush({ participationId });
      await settle();
      const edit = httpTesting.expectOne(`${event}/participations/mine`);
      expect(edit.request.method).toBe('PUT');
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

    const sent = votes.cast('k3Jd9', vote);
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

  describe('when the browser’s token has confirmed another email', () => {
    beforeEach(() => {
      localStorage.setItem(storageKey, HELD);
    });

    it('confirms this one for a new token, which takes its place', async () => {
      const votes = myVotes();
      const confirming = votes.confirmEmail('k3Jd9', 'luis@example.com', '482915');
      const first = await confirmation();
      expect(tokenOf(first)).toBe(HELD);
      refuse(first, taken);

      const second = await confirmation();
      expect(second.request.body).toEqual({ email: 'luis@example.com', code: '482915' });
      expect(tokenOf(second)).toMatch(TOKEN);
      expect(tokenOf(second)).not.toBe(HELD);
      second.flush({ vote: null });

      await expect(confirming).resolves.toBeNull();
      expect(localStorage.getItem(storageKey)).toBe(tokenOf(second));
      await expect(castThenEdited(votes)).resolves.toEqual({
        token: tokenOf(second),
        updated: false,
      });
    });

    it('keeps the browser’s until then, and tries the next code with the same new one', async () => {
      const votes = myVotes();
      const wrong = votes.confirmEmail('k3Jd9', 'luis@example.com', '111111');
      refuse(await confirmation(), taken);
      const second = await confirmation();
      refuse(second, wrongCode);
      await expect(wrong).rejects.toMatchObject({ error: wrongCode });
      expect(localStorage.getItem(storageKey)).toBe(HELD);

      await expect(confirmed(votes)).resolves.toBe(tokenOf(second));
    });

    it('fails when the new token is refused too', async () => {
      const refused = myVotes().confirmEmail('k3Jd9', 'luis@example.com', '482915');
      refuse(await confirmation(), taken);
      refuse(await confirmation(), taken);

      await expect(refused).rejects.toMatchObject({ error: taken });
    });

    it('tells the vote of the new email as its first, whatever vote the page showed', async () => {
      const votes = myVotes();
      const reading = votes.stored('k3Jd9');
      httpTesting.expectOne(`${event}/participations/mine`).flush(earlier);
      await reading;

      const confirming = votes.confirmEmail('k3Jd9', 'luis@example.com', '482915');
      refuse(await confirmation(), taken);
      (await confirmation()).flush({ vote: null });
      await confirming;

      await expect(castThenEdited(votes)).resolves.toMatchObject({ updated: false });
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

    await expect(castThenEdited(votes)).resolves.toEqual({ token, updated: false });
  });
});
