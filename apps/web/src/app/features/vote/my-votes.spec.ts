import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { CastVoteBody, PublicEvent } from '@qando/contracts/public-events';
import { MyVotes } from './my-votes';

const vote: CastVoteBody = { name: 'Luis', votes: { a: 'available', b: 'preferred' } };
const participationId = '6f1c2a0e-0000-4000-8000-0000000000aa';
const TOKEN = /^[A-Za-z0-9_-]{22}$/;
const mine = '/api/public/events/k3Jd9/participations/mine';
const forbidden = { status: 403, statusText: 'Forbidden' };

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

describe('MyVotes', () => {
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
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  /** A new instance, as after reloading the page. */
  function myVotes(): MyVotes {
    return TestBed.runInInjectionContext(() => new MyVotes());
  }

  async function answer(eventId: string, status = 201, repeated?: true): Promise<string> {
    await settle();
    const request = httpTesting.expectOne(`/api/public/events/${eventId}/participations`);
    const token = request.request.headers.get('x-vote-token') ?? '';
    if (status === 201)
      request.flush(
        { participationId, ...(repeated && { repeated }) },
        { status, statusText: 'Created' },
      );
    else request.flush(null, { status, statusText: 'Error' });
    return token;
  }

  it('sends the vote with a new 128-bit token and answers its private link', async () => {
    const sent = myVotes().cast('k3Jd9', vote);
    await settle();

    const request = httpTesting.expectOne('/api/public/events/k3Jd9/participations');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(vote);
    const token = request.request.headers.get('x-vote-token') ?? '';
    expect(token).toMatch(TOKEN);
    request.flush({ participationId }, { status: 201, statusText: 'Created' });

    await expect(sent).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${token}`);
  });

  it('fails when the send fails, and sends the same token when the voter tries again', async () => {
    const votes = myVotes();
    const failed = votes.cast('k3Jd9', vote);
    const first = await answer('k3Jd9', 500);
    await expect(failed).rejects.toMatchObject({ status: 500 });

    const retried = votes.cast('k3Jd9', vote);

    expect(await answer('k3Jd9')).toBe(first);
    await expect(retried).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${first}`);
  });

  it('keeps the token of the event after a reload, so a lost answer stores no second vote', async () => {
    const lost = myVotes().cast('k3Jd9', vote);
    const first = await answer('k3Jd9', 0);
    await expect(lost).rejects.toBeDefined();

    void myVotes().cast('k3Jd9', vote);
    await settle();

    expect(await answer('k3Jd9')).toBe(first);
  });

  it('replaces the stored vote with the new answers when an earlier send was stored but its answer lost', async () => {
    const votes = myVotes();
    const lost = votes.cast('k3Jd9', vote);
    const first = await answer('k3Jd9', 0);
    await expect(lost).rejects.toBeDefined();

    const changed: CastVoteBody = { name: 'Luis', votes: { a: 'unavailable', b: 'preferred' } };
    const retried = votes.cast('k3Jd9', changed);
    expect(await answer('k3Jd9', 201, true)).toBe(first);
    await settle();
    const edit = httpTesting.expectOne(mine);
    expect(edit.request.method).toBe('PUT');
    expect(edit.request.headers.get('x-vote-token')).toBe(first);
    expect(edit.request.body).toEqual(changed);
    edit.flush(changed);

    await expect(retried).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${first}`);
  });

  it('fails without casting when the edit fails for another reason', async () => {
    const votes = myVotes();
    const sent = votes.cast('k3Jd9', vote);
    await answer('k3Jd9');
    await sent;

    const retried = votes.cast('k3Jd9', vote);
    await settle();
    httpTesting.expectOne(mine).flush(
      { error: { code: 'VOTING_CLOSED', message: 'closed' } },
      {
        status: 409,
        statusText: 'Conflict',
      },
    );

    await expect(retried).rejects.toBeDefined();
    httpTesting.expectNone(`/api/public/events/k3Jd9/participations`);
  });

  describe('with Web Locks', () => {
    let held: string[];

    beforeEach(() => {
      held = [];
      const locks = {
        request: (name: string, callback: () => unknown) => {
          held.push(name);
          const result = Promise.resolve(callback());
          return result.finally(() => held.splice(held.indexOf(name), 1));
        },
      };
      Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
    });

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'locks');
    });

    it("reads or creates the token while holding the event's lock, so tabs never race", async () => {
      const heldWhileReading: string[][] = [];
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation((key) => {
        if (key === 'qando.voteToken.k3Jd9') heldWhileReading.push([...held]);
        return null;
      });

      void myVotes().cast('k3Jd9', vote);
      await answer('k3Jd9');

      expect(heldWhileReading).toEqual([['qando.voteToken.k3Jd9']]);
    });

    it('still sends, and retries with the same token, when the browser refuses the lock', async () => {
      Object.defineProperty(navigator, 'locks', {
        value: { request: () => Promise.reject(new DOMException('denied', 'SecurityError')) },
        configurable: true,
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      const votes = myVotes();

      const failed = votes.cast('k3Jd9', vote);
      const first = await answer('k3Jd9', 500);
      await expect(failed).rejects.toBeDefined();
      void votes.cast('k3Jd9', vote);

      expect(first).toMatch(TOKEN);
      expect(await answer('k3Jd9')).toBe(first);
    });

    it('sends the token another tab created, editing the vote it holds by then', async () => {
      const first = myVotes().cast('k3Jd9', vote);
      const second = myVotes().cast('k3Jd9', vote);
      await settle();

      const casts = httpTesting.match(`/api/public/events/k3Jd9/participations`);
      const [token, ...others] = casts.map(({ request }) => request.headers.get('x-vote-token'));
      expect(others).toEqual([token]);
      casts.forEach((cast, at) => {
        cast.flush(
          { participationId, ...(at > 0 && { repeated: true }) },
          { status: 201, statusText: 'Created' },
        );
      });
      await settle();
      const edit = httpTesting.expectOne(mine);
      expect(edit.request.headers.get('x-vote-token')).toBe(token);
      edit.flush(vote);

      await expect(first).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${token}`);
      await expect(second).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${token}`);
    });
  });

  it('keeps its own token while the page is open, even if another tab stores a new one', async () => {
    const votes = myVotes();
    const sent = votes.cast('k3Jd9', vote);
    const first = await answer('k3Jd9');
    await sent;
    localStorage.setItem('qando.voteToken.k3Jd9', 'BBBBBBBBBBBBBBBBBBBBBB');

    void votes.cast('k3Jd9', vote);
    await settle();

    const edit = httpTesting.expectOne(mine);
    expect(edit.request.headers.get('x-vote-token')).toBe(first);
    edit.flush(vote);
  });

  it('gives each event its own token', async () => {
    const votes = myVotes();
    void votes.cast('k3Jd9', vote);
    void votes.cast('x8Pq2', vote);
    await settle();

    const first = await answer('k3Jd9');
    const second = await answer('x8Pq2');

    expect(first).toMatch(TOKEN);
    expect(second).toMatch(TOKEN);
    expect(second).not.toBe(first);
  });

  it('still sends, and keeps the token while the page is open, when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const votes = myVotes();

    const failed = votes.cast('k3Jd9', vote);
    const first = await answer('k3Jd9', 500);
    await expect(failed).rejects.toBeDefined();
    void votes.cast('k3Jd9', vote);

    expect(first).toMatch(TOKEN);
    expect(await answer('k3Jd9')).toBe(first);
  });

  describe('the stored vote', () => {
    const LINK_TOKEN = 'gnBC8IUdhskzM84pbChyLw';
    const stored = { name: 'Luis', votes: { a: 'available', b: 'preferred' } } as const;

    async function answered<T>(reading: Promise<T>, body: object): Promise<T> {
      await settle();
      httpTesting.expectOne(mine).flush(body);
      return reading;
    }

    it('is none, without asking the API, when this browser holds no token for the event', async () => {
      await expect(myVotes().stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
    });

    it('is the vote this browser cast, read with its token', async () => {
      const sent = myVotes().cast('k3Jd9', vote);
      const token = await answer('k3Jd9');
      await sent;

      const read = myVotes().stored('k3Jd9');
      await settle();
      const request = httpTesting.expectOne(mine);
      expect(request.request.method).toBe('GET');
      expect(request.request.headers.get('x-vote-token')).toBe(token);
      request.flush(stored);

      await expect(read).resolves.toEqual({ kind: 'voted', vote: stored });
    });

    it('edits the vote it read, even if another tab opens a private link for another vote', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', LINK_TOKEN);
      const votes = myVotes();
      const read = votes.stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush(stored);
      await read;
      localStorage.setItem('qando.voteToken.k3Jd9', 'BBBBBBBBBBBBBBBBBBBBBB');

      void votes.cast('k3Jd9', vote);
      await settle();

      const edit = httpTesting.expectOne(mine);
      expect(edit.request.method).toBe('PUT');
      expect(edit.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
      edit.flush(vote);
    });

    it('is none when the token of this browser holds no vote (its send failed)', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', LINK_TOKEN);

      const read = myVotes().stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush(null, forbidden);

      await expect(read).resolves.toEqual({ kind: 'none' });
    });

    describe('of somebody on the event’s list who has not voted', () => {
      const listed = { name: 'Luis', votes: null };

      it('is theirs to cast, from the link of their own', async () => {
        const votes = myVotes();
        votes.claim('k3Jd9', LINK_TOKEN);

        const read = answered(votes.stored('k3Jd9'), listed);

        await expect(read).resolves.toEqual({ kind: 'listed', name: 'Luis' });
      });

      it('is theirs after a reload too', async () => {
        const votes = myVotes();
        votes.claim('k3Jd9', LINK_TOKEN);
        await answered(votes.stored('k3Jd9'), listed);

        const read = answered(myVotes().stored('k3Jd9'), listed);

        await expect(read).resolves.toEqual({ kind: 'listed', name: 'Luis' });
      });

      it('is cast with the link of their own, which it gives back', async () => {
        const votes = myVotes();
        votes.claim('k3Jd9', LINK_TOKEN);
        await answered(votes.stored('k3Jd9'), listed);

        const sent = votes.cast('k3Jd9', vote);

        expect(await answer('k3Jd9')).toBe(LINK_TOKEN);
        await expect(sent).resolves.toEqual({
          link: `/vote/k3Jd9/my-vote#t=${LINK_TOKEN}`,
          updated: false,
        });
      });
    });

    describe('of the organizer', () => {
      const key = 'qando.voteToken.k3Jd9';
      const theirs = 'ownownownownownownowno';

      async function read(token: string, body: object = { ...vote, byOrganizer: true }) {
        await settle();
        const asked = httpTesting.expectOne(mine);
        expect(asked.request.method).toBe('GET');
        expect(asked.request.headers.get('x-vote-token')).toBe(token);
        asked.flush(body);
      }

      async function unread(): Promise<void> {
        await settle();
        httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });
      }

      async function edited(): Promise<string | null> {
        await settle();
        const request = httpTesting.expectOne(mine);
        expect(request.request.method).toBe('PUT');
        request.flush(vote);
        return request.request.headers.get('x-vote-token');
      }

      beforeEach(() => {
        localStorage.setItem(key, theirs);
      });

      it('is any other where no account has been signed in', async () => {
        const stored = myVotes().stored('k3Jd9');
        await read(theirs);

        await expect(stored).resolves.toMatchObject({ kind: 'voted' });
      });

      it('is none once left to their session, and whoever votes here casts another', async () => {
        myVotes().leaveToSession('k3Jd9');
        const votes = myVotes();
        const stored = votes.stored('k3Jd9');
        await read(theirs);
        await expect(stored).resolves.toEqual({ kind: 'none' });

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs);
        const token = await answer('k3Jd9');
        await expect(sent).resolves.toHaveProperty('updated', false);
        expect(token).not.toBe(theirs);

        const again = myVotes().stored('k3Jd9');
        await read(token, vote);
        await expect(again).resolves.toEqual({ kind: 'voted', vote });
      });

      it('is not edited either from the tab that had cast it', async () => {
        localStorage.clear();
        const votes = myVotes();
        const first = votes.cast('k3Jd9', vote);
        const own = await answer('k3Jd9');
        await first;
        votes.leaveToSession('k3Jd9');
        const stored = votes.stored('k3Jd9');
        await read(own);
        await expect(stored).resolves.toEqual({ kind: 'none' });

        const sent = votes.cast('k3Jd9', vote);
        await read(own);
        expect(await answer('k3Jd9')).not.toBe(own);
        await expect(sent).resolves.toHaveProperty('updated', false);
      });

      it.each([
        ['in the tab that had cast it', false],
        ['once another tab has stored a vote', true],
      ])('is not edited though it could not be read, %s', async (_where, another) => {
        const votes = myVotes();
        const shown = votes.stored('k3Jd9');
        await read(theirs);
        await shown;
        votes.leaveToSession('k3Jd9');
        const stored = votes.stored('k3Jd9');
        await unread();
        await expect(stored).resolves.toMatchObject({ kind: 'unread' });
        if (another) {
          const tab = myVotes();
          const first = tab.cast('k3Jd9', vote);
          await read(theirs);
          await answer('k3Jd9');
          await first;
        }

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs);
        const token = await answer('k3Jd9');
        expect(token).not.toBe(theirs);
        expect(localStorage.getItem(key)).toBe(token);
        await sent;
      });

      it('is not edited when whose it is could not be asked, once another tab has stored a vote', async () => {
        myVotes().leaveToSession('k3Jd9');
        const [votes, tab] = [myVotes(), myVotes()];
        const stored = votes.stored('k3Jd9');
        await read(theirs);
        await stored;
        const failed = votes.cast('k3Jd9', vote);
        await unread();
        await expect(failed).rejects.toMatchObject({ status: 500 });
        const first = tab.cast('k3Jd9', vote);
        await read(theirs);
        const another = await answer('k3Jd9');
        await first;

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs);
        expect(await answer('k3Jd9')).toBe(another);
        await sent;
      });

      it('is none where the browser refuses its storage', async () => {
        localStorage.clear();
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new Error('refused');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw new Error('refused');
        });
        const votes = myVotes();
        const first = votes.cast('k3Jd9', vote);
        const own = await answer('k3Jd9');
        await first;
        votes.leaveToSession('k3Jd9');

        const stored = votes.stored('k3Jd9');
        await read(own);
        await expect(stored).resolves.toEqual({ kind: 'none' });
        const sent = votes.cast('k3Jd9', vote);
        expect(await answer('k3Jd9')).not.toBe(own);
        await sent;
      });

      it('comes back to every tab with its private link', async () => {
        const votes = myVotes();
        const shown = votes.stored('k3Jd9');
        await read(theirs);
        await shown;
        votes.leaveToSession('k3Jd9');
        const another = myVotes();
        another.claim('k3Jd9', theirs);
        const opened = another.stored('k3Jd9');
        await read(theirs);
        await opened;

        const stored = votes.stored('k3Jd9');
        await read(theirs);
        await expect(stored).resolves.toMatchObject({ kind: 'voted' });
      });

      it('is not edited from a tab that could not read it, once another opens its private link', async () => {
        const [votes, another] = [myVotes(), myVotes()];
        votes.leaveToSession('k3Jd9');
        const stored = votes.stored('k3Jd9');
        await unread();
        await stored;
        another.claim('k3Jd9', theirs);
        const opened = another.stored('k3Jd9');
        await read(theirs);
        await opened;

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs);
        expect(await answer('k3Jd9')).not.toBe(theirs);
        await sent;
      });

      it('goes with the private link that held no vote, for whoever votes here not to be told of it', async () => {
        localStorage.clear();
        const votes = myVotes();
        votes.claim('k3Jd9', 'copied in part');
        await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'unknownLink' });

        votes.leaveToSession('k3Jd9');

        await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
      });

      it('leaves its token to nobody else once it has gone with its options', async () => {
        const votes = myVotes();
        votes.leaveToSession('k3Jd9');
        const gone = async () => {
          await settle();
          httpTesting.expectOne(mine).flush(null, forbidden);
        };
        const stored = votes.stored('k3Jd9');
        await gone();
        await expect(stored).resolves.toEqual({ kind: 'none' });

        const sent = votes.cast('k3Jd9', vote);
        await gone();
        expect(await answer('k3Jd9')).not.toBe(theirs);
        await sent;
      });

      it('leaves any other as it was', async () => {
        const votes = myVotes();
        votes.leaveToSession('k3Jd9');
        const stored = votes.stored('k3Jd9');
        await read(theirs, vote);

        await expect(stored).resolves.toEqual({ kind: 'voted', vote });
      });

      it('leaves somebody on the event’s list as they were, to vote with their own link', async () => {
        const listed = { name: 'Luis', votes: null };
        const votes = myVotes();
        votes.leaveToSession('k3Jd9');
        const stored = votes.stored('k3Jd9');
        await read(theirs, listed);
        await expect(stored).resolves.toEqual({ kind: 'listed', name: 'Luis' });

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs, listed);

        expect(await answer('k3Jd9')).toBe(theirs);
        await sent;
      });

      it('leaves nothing where this browser holds no token', () => {
        expect(myVotes().holds('k3Jd9')).toBe(true);
        localStorage.clear();
        expect(myVotes().holds('k3Jd9')).toBe(false);

        myVotes().leaveToSession('k3Jd9');

        expect(localStorage).toHaveLength(0);
      });

      it('comes back to the browser with its private link, also once reloaded', async () => {
        const votes = myVotes();
        votes.leaveToSession('k3Jd9');
        votes.claim('k3Jd9', theirs);
        const opened = votes.stored('k3Jd9');
        await read(theirs);
        await expect(opened).resolves.toMatchObject({ kind: 'voted' });

        const reloaded = myVotes().stored('k3Jd9');
        await read(theirs);
        await expect(reloaded).resolves.toMatchObject({ kind: 'voted' });
      });

      it('is still edited from the tab that showed it before', async () => {
        const shows = myVotes();
        const shown = shows.stored('k3Jd9');
        await read(theirs);
        await shown;
        myVotes().leaveToSession('k3Jd9');

        const sent = shows.cast('k3Jd9', vote);
        expect(await edited()).toBe(theirs);
        await expect(sent).resolves.toHaveProperty('updated', true);
      });

      it.each([
        ['the organizer’s is not edited', { ...vote, byOrganizer: true }, false],
        ['any other is, as two tabs store one vote', vote, true],
      ])('from a tab opened before this browser held it, %s', async (_what, body, same) => {
        localStorage.clear();
        const votes = myVotes();
        await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
        localStorage.setItem(key, theirs);
        myVotes().leaveToSession('k3Jd9');

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs, body);
        expect((await answer('k3Jd9', 201, same || undefined)) === theirs).toBe(same);
        if (same) expect(await edited()).toBe(theirs);
        await sent;
      });

      it('gives two tabs that find none the same new token', async () => {
        myVotes().leaveToSession('k3Jd9');
        const tabs = [myVotes(), myVotes()];
        for (const tab of tabs) {
          const stored = tab.stored('k3Jd9');
          await read(theirs);
          await stored;
        }
        const [first, second] = tabs.map((tab) => tab.cast('k3Jd9', vote));
        await settle();
        httpTesting.match(mine).forEach((asked) => {
          asked.flush({ ...vote, byOrganizer: true });
        });
        await settle();
        const sent = httpTesting.match('/api/public/events/k3Jd9/participations');
        sent.forEach((request) => {
          request.flush({ participationId }, { status: 201, statusText: 'Created' });
        });
        await Promise.all([first, second]);

        const tokens = sent.map(({ request }) => request.headers.get('x-vote-token'));
        expect(tokens).toHaveLength(2);
        expect(tokens[1]).toBe(tokens[0]);
        expect(tokens[0]).not.toBe(theirs);
      });

      it.each([
        ['is not edited by whoever votes here', { ...vote, byOrganizer: true }, false],
        ['any other is edited', vote, true],
      ])('unread as the page opened, %s', async (_what, body, same) => {
        const votes = myVotes();
        votes.leaveToSession('k3Jd9');
        const stored = votes.stored('k3Jd9');
        await unread();
        await expect(stored).resolves.toMatchObject({ kind: 'unread' });

        const sent = votes.cast('k3Jd9', vote);
        await read(theirs, body);
        const token = await answer('k3Jd9', 201, same || undefined);
        if (same) expect(await edited()).toBe(theirs);

        expect(token === theirs).toBe(same);
        await expect(sent).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${token}`);
      });
    });

    it('is unread when the API cannot answer, and the vote goes at once with its token', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', LINK_TOKEN);
      const votes = myVotes();

      const read = votes.stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });
      await expect(read).resolves.toMatchObject({ kind: 'unread', error: { status: 500 } });
      void votes.cast('k3Jd9', vote);

      expect(await answer('k3Jd9')).toBe(LINK_TOKEN);
    });

    it("is the vote of the private link's token, which replaces the browser's own", async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', 'BBBBBBBBBBBBBBBBBBBBBB');
      const votes = myVotes();
      votes.claim('k3Jd9', LINK_TOKEN);

      const read = votes.stored('k3Jd9');
      await settle();
      const request = httpTesting.expectOne(mine);
      expect(request.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
      request.flush(stored);

      await expect(read).resolves.toEqual({ kind: 'voted', vote: stored });
      expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe(LINK_TOKEN);
    });

    it("edits the private link's vote when the voter confirms", async () => {
      const votes = myVotes();
      votes.claim('k3Jd9', LINK_TOKEN);
      await answered(votes.stored('k3Jd9'), stored);

      const sent = votes.cast('k3Jd9', vote);
      await settle();
      const edit = httpTesting.expectOne(mine);
      expect(edit.request.method).toBe('PUT');
      expect(edit.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
      edit.flush(vote);

      await expect(sent).resolves.toEqual({
        link: `/vote/k3Jd9/my-vote#t=${LINK_TOKEN}`,
        updated: true,
      });
    });

    it('keeps the private link’s token on the page when storage is blocked', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      const votes = myVotes();
      votes.claim('k3Jd9', LINK_TOKEN);

      const read = votes.stored('k3Jd9');
      await settle();
      const request = httpTesting.expectOne(mine);
      expect(request.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
      request.flush(stored);

      await expect(read).resolves.toEqual({ kind: 'voted', vote: stored });
    });

    it('is an unknown link when the private link’s token holds no vote of the event', async () => {
      const votes = myVotes();
      votes.claim('k3Jd9', LINK_TOKEN);

      const read = votes.stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush(null, forbidden);

      await expect(read).resolves.toEqual({ kind: 'unknownLink' });
    });

    describe('of a private link that could not be read', () => {
      const BROWSER_TOKEN = 'BBBBBBBBBBBBBBBBBBBBBB';

      async function unreadLink(): Promise<MyVotes> {
        localStorage.setItem('qando.voteToken.k3Jd9', BROWSER_TOKEN);
        const votes = myVotes();
        votes.claim('k3Jd9', LINK_TOKEN);
        const read = votes.stored('k3Jd9');
        await settle();
        httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });
        await expect(read).rejects.toMatchObject({ status: 500 });
        return votes;
      }

      it.each([
        ['on the same page', (votes: MyVotes) => votes],
        ['once the page is loaded again', () => myVotes()],
      ])('fails, and is read when asked again %s', async (_where, asked) => {
        const votes = asked(await unreadLink());
        expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe(BROWSER_TOKEN);
        expect(votes.openedByLink('k3Jd9')).toBe(true);

        const read = votes.stored('k3Jd9');
        await settle();
        const request = httpTesting.expectOne(mine);
        expect(request.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
        request.flush(stored);

        await expect(read).resolves.toEqual({ kind: 'voted', vote: stored });
        expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe(LINK_TOKEN);
        expect(votes.openedByLink('k3Jd9')).toBe(false);
        expect(myVotes().openedByLink('k3Jd9')).toBe(false);
      });

      it('is an unknown link once found to hold none, and the voting link after a reload', async () => {
        const votes = await unreadLink();
        const read = votes.stored('k3Jd9');
        await settle();
        httpTesting.expectOne(mine).flush(null, forbidden);
        await settle();
        httpTesting.expectOne(mine).flush(stored);

        await expect(read).resolves.toEqual({ kind: 'unknownLink' });
        expect(myVotes().openedByLink('k3Jd9')).toBe(false);
      });

      it('gives way to a link copied in part opened next, also after a reload', async () => {
        const votes = await unreadLink();

        votes.claim('k3Jd9', 'gnBC8IU');

        expect(myVotes().openedByLink('k3Jd9')).toBe(false);
      });

      it('is kept for its own event alone', async () => {
        await unreadLink();

        expect(myVotes().openedByLink('other')).toBe(false);
      });
    });

    it('retries a new vote behind an unknown link with its own token when storage is blocked', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
      const votes = myVotes();
      votes.claim('k3Jd9', 'gnBC8IU');
      await votes.stored('k3Jd9');
      const failed = votes.cast('k3Jd9', vote);
      const first = await answer('k3Jd9', 500);
      await expect(failed).rejects.toBeDefined();

      const again = votes.cast('k3Jd9', vote);
      expect(await answer('k3Jd9', 500)).toBe(first);
      await expect(again).rejects.toBeDefined();

      const read = votes.stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush(null, forbidden);
      await expect(read).resolves.toEqual({ kind: 'none' });
      void votes.cast('k3Jd9', vote);
      expect(await answer('k3Jd9')).toBe(first);
    });

    describe('from a link copied in part, in a browser that holds a vote', () => {
      const BROWSER_TOKEN = 'BBBBBBBBBBBBBBBBBBBBBB';

      async function openedPartialLink(own: object | null, status = 200): Promise<MyVotes> {
        localStorage.setItem('qando.voteToken.k3Jd9', BROWSER_TOKEN);
        const votes = myVotes();
        votes.claim('k3Jd9', 'gnBC8IU');
        const read = votes.stored('k3Jd9');
        await settle();
        const request = httpTesting.expectOne(mine);
        expect(request.request.method).toBe('GET');
        expect(request.request.headers.get('x-vote-token')).toBe(BROWSER_TOKEN);
        request.flush(own, { status, statusText: status === 200 ? 'OK' : 'Error' });
        await expect(read).resolves.toEqual({ kind: 'unknownLink' });
        return votes;
      }

      it('edits the browser’s vote when the voter types its name again', async () => {
        const votes = await openedPartialLink({ name: 'Luis', votes: {} });

        const sent = votes.cast('k3Jd9', { ...vote, name: '  luis ' });
        await settle();
        const edit = httpTesting.expectOne(mine);
        expect(edit.request.method).toBe('PUT');
        expect(edit.request.headers.get('x-vote-token')).toBe(BROWSER_TOKEN);
        edit.flush(vote);

        await expect(sent).resolves.toHaveProperty(
          'link',
          `/vote/k3Jd9/my-vote#t=${BROWSER_TOKEN}`,
        );
      });

      it('never takes a token another tab stored meanwhile, whose vote it never showed', async () => {
        const votes = await openedPartialLink({ name: 'María', votes: {} });
        localStorage.setItem('qando.voteToken.k3Jd9', 'CCCCCCCCCCCCCCCCCCCCCC');

        void votes.cast('k3Jd9', vote);

        expect(['CCCCCCCCCCCCCCCCCCCCCC', BROWSER_TOKEN]).not.toContain(await answer('k3Jd9'));
      });

      it('casts a new vote with a new token, leaving the browser’s vote alone, for another name', async () => {
        const votes = await openedPartialLink({ name: 'María', votes: {} });

        const sent = votes.cast('k3Jd9', vote);
        const token = await answer('k3Jd9');

        expect(token).toMatch(TOKEN);
        expect(token).not.toBe(BROWSER_TOKEN);
        await expect(sent).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${token}`);
        expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe(token);
      });

      it('casts one new vote for two presses at once', async () => {
        const votes = await openedPartialLink({ name: 'María', votes: {} });

        void votes.cast('k3Jd9', vote);
        void votes.cast('k3Jd9', vote);
        await settle();

        const sent = httpTesting.match('/api/public/events/k3Jd9/participations');
        const tokens = sent.map(({ request }) => request.headers.get('x-vote-token'));
        expect(tokens).toHaveLength(2);
        expect(tokens[1]).toBe(tokens[0]);
      });

      it('casts a new vote on an anonymous event, where no name tells the voter', async () => {
        const votes = await openedPartialLink({ votes: {} });

        void votes.cast('k3Jd9', { votes: vote.votes });

        expect(await answer('k3Jd9')).not.toBe(BROWSER_TOKEN);
      });

      it('casts a new vote when the browser’s vote could not be read', async () => {
        const votes = await openedPartialLink(null, 500);

        void votes.cast('k3Jd9', vote);

        expect(await answer('k3Jd9')).not.toBe(BROWSER_TOKEN);
      });

      it('retries the edit of the browser’s vote with its token, whatever another tab stored', async () => {
        const votes = await openedPartialLink({ name: 'Luis', votes: {} });
        const failed = votes.cast('k3Jd9', vote);
        await settle();
        httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });
        await expect(failed).rejects.toBeDefined();
        localStorage.setItem('qando.voteToken.k3Jd9', 'CCCCCCCCCCCCCCCCCCCCCC');

        void votes.cast('k3Jd9', vote);
        await settle();

        const edit = httpTesting.expectOne(mine);
        expect(edit.request.headers.get('x-vote-token')).toBe(BROWSER_TOKEN);
        edit.flush(vote);
      });

      it('retries a new vote with its own token', async () => {
        const votes = await openedPartialLink({ name: 'María', votes: {} });
        const failed = votes.cast('k3Jd9', vote);
        const first = await answer('k3Jd9', 500);
        await expect(failed).rejects.toBeDefined();

        void votes.cast('k3Jd9', vote);

        expect(await answer('k3Jd9')).toBe(first);
      });
    });

    describe('from a link of another event, in a browser that holds a vote', () => {
      const BROWSER_TOKEN = 'BBBBBBBBBBBBBBBBBBBBBB';

      async function openedForeignLink(own: object): Promise<MyVotes> {
        localStorage.setItem('qando.voteToken.k3Jd9', BROWSER_TOKEN);
        const votes = myVotes();
        votes.claim('k3Jd9', LINK_TOKEN);
        const read = votes.stored('k3Jd9');
        await settle();
        const linkRead = httpTesting.expectOne(mine);
        expect(linkRead.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
        linkRead.flush(null, forbidden);
        await settle();
        const ownRead = httpTesting.expectOne(mine);
        expect(ownRead.request.headers.get('x-vote-token')).toBe(BROWSER_TOKEN);
        ownRead.flush(own);
        await expect(read).resolves.toEqual({ kind: 'unknownLink' });
        expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe(BROWSER_TOKEN);
        return votes;
      }

      it('casts a new vote with a new token, never the link’s (taken by the other event)', async () => {
        const votes = await openedForeignLink({ name: 'María', votes: {} });

        const sent = votes.cast('k3Jd9', vote);
        const token = await answer('k3Jd9');

        expect([LINK_TOKEN, BROWSER_TOKEN]).not.toContain(token);
        await expect(sent).resolves.toHaveProperty('link', `/vote/k3Jd9/my-vote#t=${token}`);
      });

      it('edits the browser’s vote when the voter types its name again', async () => {
        const votes = await openedForeignLink({ name: 'Luis', votes: {} });

        void votes.cast('k3Jd9', vote);
        await settle();

        const edit = httpTesting.expectOne(mine);
        expect(edit.request.method).toBe('PUT');
        expect(edit.request.headers.get('x-vote-token')).toBe(BROWSER_TOKEN);
        edit.flush(vote);
      });
    });

    it('is an unknown link, casting with a new token, when the browser holds no token', async () => {
      const votes = myVotes();
      votes.claim('k3Jd9', 'gnBC8IU');

      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'unknownLink' });
      void votes.cast('k3Jd9', vote);
      expect(await answer('k3Jd9')).toMatch(TOKEN);
    });
  });

  it('shares with a tab opened empty the token of a vote cast behind an unknown link', async () => {
    const alice = myVotes();
    await alice.stored('k3Jd9');
    const bob = myVotes();
    bob.claim('k3Jd9', 'gnBC8IU');
    await bob.stored('k3Jd9');
    void bob.cast('k3Jd9', vote);
    const token = await answer('k3Jd9');

    void alice.cast('k3Jd9', vote);

    expect(await answer('k3Jd9')).toBe(token);
  });

  it("never shares a private link's token whose mark could not be stored", async () => {
    const LINK_TOKEN = 'gnBC8IUdhskzM84pbChyLw';
    const alice = myVotes();
    await alice.stored('k3Jd9');
    const store = localStorage.setItem.bind(localStorage);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
      if (key.endsWith('.fromLink')) throw new DOMException('full', 'QuotaExceededError');
      store(key, value);
    });
    const bob = myVotes();
    bob.claim('k3Jd9', LINK_TOKEN);
    const read = bob.stored('k3Jd9');
    await settle();
    httpTesting.expectOne(mine).flush({ name: 'Bob', votes: {} });
    await read;
    vi.restoreAllMocks();

    void alice.cast('k3Jd9', vote);

    expect(await answer('k3Jd9')).not.toBe(LINK_TOKEN);
  });

  describe('a vote sent from a page opened before a private link in another tab', () => {
    const LINK_TOKEN = 'gnBC8IUdhskzM84pbChyLw';
    const eventUrl = '/api/public/events/k3Jd9';
    const withoutList: PublicEvent = {
      title: 'Cena de verano',
      organizerName: 'Marta',
      note: null,
      deadline: '2026-07-01',
      timeZone: 'Europe/Madrid',
      voterIdentity: 'named',
      state: 'open',
      options: [
        {
          id: '6f1c2a0e-0000-4000-8000-000000000001',
          dates: { kind: 'single', date: '2026-07-06' },
          time: null,
        },
      ],
      confirmedOption: null,
    };
    const withList: PublicEvent = { ...withoutList, hasVoterList: true };
    const ana = { name: 'Ana', votes: null };
    const anasVote = { name: 'Ana', votes: { a: 'preferred' } };
    const marta = { name: 'Marta', votes: {}, byOrganizer: true };
    const error = { status: 500, statusText: 'Error' };

    async function opens(token: string, held: object | null): Promise<void> {
      await settle();
      const request = httpTesting.expectOne(mine);
      expect(request.request.method).toBe('GET');
      expect(request.request.headers.get('x-vote-token')).toBe(token);
      if (held === null) request.flush(null, forbidden);
      else request.flush(held);
    }

    async function isOf(event: PublicEvent): Promise<void> {
      await settle();
      httpTesting.expectOne(eventUrl).flush(event);
    }

    async function opensLink(held: object): Promise<MyVotes> {
      const votes = myVotes();
      votes.claim('k3Jd9', LINK_TOKEN);
      const read = votes.stored('k3Jd9');
      await opens(LINK_TOKEN, held);
      await read;
      return votes;
    }

    /** Its answer is lost: it may have arrived or not. */
    async function sends(votes: MyVotes): Promise<string> {
      const failed = votes.cast('k3Jd9', vote);
      const token = await answer('k3Jd9', 0);
      await expect(failed).rejects.toMatchObject({ status: 0 });
      expect(token).not.toBe(LINK_TOKEN);
      return token;
    }

    async function openedEmpty(): Promise<MyVotes> {
      const votes = myVotes();
      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'none' });
      return votes;
    }

    async function openedByPartialLink(): Promise<MyVotes> {
      const votes = myVotes();
      votes.claim('k3Jd9', 'gnBC8IU');
      await expect(votes.stored('k3Jd9')).resolves.toEqual({ kind: 'unknownLink' });
      return votes;
    }

    for (const [page, opened] of [
      ['opened empty', openedEmpty],
      ['opened by a link copied in part', openedByPartialLink],
    ] as const) {
      describe(page, () => {
        let sent: string;

        beforeEach(async () => {
          const votes = await opened();
          await opensLink(ana);
          sent = await sends(votes);
        });

        it('is the browser’s after a reload, once it has arrived', async () => {
          const read = myVotes().stored('k3Jd9');
          await opens(sent, vote);

          await expect(read).resolves.toEqual({ kind: 'voted', vote });
        });

        it('leaves the browser whoever the link is of on the event’s list, on every page loaded since', async () => {
          for (const reloaded of [myVotes(), myVotes()]) {
            const read = reloaded.stored('k3Jd9');
            await opens(sent, null);
            await isOf(withList);
            await opens(LINK_TOKEN, ana);
            await expect(read).resolves.toEqual({ kind: 'listed', name: 'Ana' });

            void reloaded.cast('k3Jd9', vote);
            expect(await answer('k3Jd9')).toBe(LINK_TOKEN);
          }
        });

        it('leaves the browser the vote they had sent by then', async () => {
          const reloaded = myVotes();
          const read = reloaded.stored('k3Jd9');
          await opens(sent, null);
          await isOf(withList);
          await opens(LINK_TOKEN, anasVote);
          await expect(read).resolves.toEqual({ kind: 'voted', vote: anasVote });

          void reloaded.cast('k3Jd9', vote);
          await settle();
          const edit = httpTesting.expectOne(mine);
          expect(edit.request.method).toBe('PUT');
          expect(edit.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
        });

        it('is sent again with its own token in an event without a list, never as the link’s', async () => {
          const reloaded = myVotes();
          const read = reloaded.stored('k3Jd9');
          await opens(sent, null);
          await isOf(withoutList);
          await expect(read).resolves.toEqual({ kind: 'none' });

          void reloaded.cast('k3Jd9', vote);

          expect(await answer('k3Jd9')).toBe(sent);
        });

        it('is sent again with its own token once the link is of nobody on the list', async () => {
          const reloaded = myVotes();
          const read = reloaded.stored('k3Jd9');
          await opens(sent, null);
          await isOf(withList);
          await opens(LINK_TOKEN, null);
          await expect(read).resolves.toEqual({ kind: 'none' });

          void reloaded.cast('k3Jd9', vote);

          expect(await answer('k3Jd9')).toBe(sent);
        });

        it.each([
          ['whether the event has a list', () => undefined],
          ['whose the link is', () => isOf(withList)],
        ])('leaves it to be asked again when it cannot be read %s', async (_what, before) => {
          const reloaded = myVotes();
          const read = reloaded.stored('k3Jd9');
          await opens(sent, null);
          await before();
          await settle();
          httpTesting.expectOne(({ url }) => url.startsWith(eventUrl)).flush(null, error);
          await expect(read).resolves.toMatchObject({ kind: 'unread', error });

          const again = reloaded.stored('k3Jd9');
          await opens(sent, null);
          await isOf(withList);
          await opens(LINK_TOKEN, ana);
          await expect(again).resolves.toEqual({ kind: 'listed', name: 'Ana' });
        });
      });
    }

    it('leaves the browser whoever the link is of, also once the organizer has signed in and out of it', async () => {
      const votes = await openedEmpty();
      await opensLink(ana);
      myVotes().leaveToSession('k3Jd9');
      const sent = await sends(votes);
      myVotes().leaveToSession('k3Jd9');

      const next = myVotes();
      const read = next.stored('k3Jd9');
      await opens(sent, null);
      await isOf(withList);
      await opens(LINK_TOKEN, ana);
      await expect(read).resolves.toEqual({ kind: 'listed', name: 'Ana' });
      void next.cast('k3Jd9', vote);

      expect(await answer('k3Jd9')).toBe(LINK_TOKEN);
    });

    it('never brings back the organizer’s, left to their session before it', async () => {
      (await opensLink(marta)).leaveToSession('k3Jd9');
      const votes = myVotes();
      const read = votes.stored('k3Jd9');
      await opens(LINK_TOKEN, marta);
      await expect(read).resolves.toEqual({ kind: 'none' });
      const sent = await sends(votes);

      const reloaded = myVotes().stored('k3Jd9');
      await opens(sent, null);
      await isOf(withList);
      await opens(LINK_TOKEN, marta);

      await expect(reloaded).resolves.toEqual({ kind: 'none' });
    });

    it('never brings back the organizer’s, left to their session after it', async () => {
      const votes = await openedEmpty();
      await opensLink(marta);
      const sent = await sends(votes);
      myVotes().leaveToSession('k3Jd9');

      const next = myVotes();
      const read = next.stored('k3Jd9');
      await opens(sent, null);
      await isOf(withList);
      await opens(LINK_TOKEN, marta);
      await expect(read).resolves.toEqual({ kind: 'none' });
      const failed = next.cast('k3Jd9', vote);
      await opens(sent, null);
      const last = await answer('k3Jd9', 0);
      await expect(failed).rejects.toMatchObject({ status: 0 });

      const reloaded = myVotes().stored('k3Jd9');
      await opens(last, null);
      await isOf(withList);
      await opens(LINK_TOKEN, marta);
      await expect(reloaded).resolves.toEqual({ kind: 'none' });
    });

    it('never goes on with the link of another event', async () => {
      const votes = await openedEmpty();
      await opensLink(ana);
      const failed = votes.cast('other', vote);
      await answer('other', 0);
      await expect(failed).rejects.toMatchObject({ status: 0 });

      const reloaded = myVotes().stored('other');
      await settle();
      httpTesting.expectOne('/api/public/events/other/participations/mine').flush(null, forbidden);

      await expect(reloaded).resolves.toEqual({ kind: 'none' });
    });

    it('leaves a page opened by a link of no vote as it was', async () => {
      await opensLink(ana);
      const unknown = 'uuuuuuuuuuuuuuuuuuuuuu';
      const votes = myVotes();
      votes.claim('k3Jd9', unknown);

      const read = votes.stored('k3Jd9');
      await opens(unknown, null);
      await opens(LINK_TOKEN, ana);

      await expect(read).resolves.toEqual({ kind: 'unknownLink' });
    });
  });

  describe('a private link’s token kept here, which may open nothing any more', () => {
    const LINK_TOKEN = 'gnBC8IUdhskzM84pbChyLw';
    const ana = { name: 'Ana', votes: null };
    const error = { status: 500, statusText: 'Error' };

    beforeEach(() => {
      localStorage.setItem('qando.voteToken.k3Jd9', LINK_TOKEN);
      localStorage.setItem('qando.voteToken.k3Jd9.fromLink', LINK_TOKEN);
    });

    async function opens(held: object | null, refused = forbidden): Promise<void> {
      await settle();
      const request = httpTesting.expectOne(mine);
      expect(request.request.method).toBe('GET');
      expect(request.request.headers.get('x-vote-token')).toBe(LINK_TOKEN);
      if (held === null) request.flush(null, refused);
      else request.flush(held);
    }

    async function reads(votes: MyVotes, ...answered: Parameters<typeof opens>): Promise<string> {
      const read = votes.stored('k3Jd9');
      await opens(...answered);
      return (await read).kind;
    }

    it('is not that of whoever votes here next, who gets another', async () => {
      const votes = myVotes();
      await expect(reads(votes, null)).resolves.toBe('none');

      const failed = votes.cast('k3Jd9', vote);
      const sent = await answer('k3Jd9', 0);
      await expect(failed).rejects.toMatchObject({ status: 0 });
      void votes.cast('k3Jd9', vote);

      expect(sent).not.toBe(LINK_TOKEN);
      expect(await answer('k3Jd9')).toBe(sent);
    });

    it('is not theirs either on a page that had found whose it was', async () => {
      const votes = myVotes();
      await expect(reads(votes, ana)).resolves.toBe('listed');
      await expect(reads(votes, null)).resolves.toBe('none');

      void votes.cast('k3Jd9', vote);

      expect(await answer('k3Jd9')).not.toBe(LINK_TOKEN);
    });

    it('is not theirs either in the same tab where the browser refuses its storage', async () => {
      localStorage.clear();
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('refused');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('refused');
      });
      const votes = myVotes();
      votes.claim('k3Jd9', LINK_TOKEN);
      await expect(reads(votes, ana)).resolves.toBe('listed');
      await expect(reads(votes, null)).resolves.toBe('none');

      void votes.cast('k3Jd9', vote);

      expect(await answer('k3Jd9')).not.toBe(LINK_TOKEN);
    });

    describe('when it could not be read', () => {
      let votes: MyVotes;

      beforeEach(async () => {
        votes = myVotes();
        await expect(reads(votes, null, error)).resolves.toBe('unread');
      });

      it('is asked for before a vote is sent, which gets another once it opens nothing', async () => {
        void votes.cast('k3Jd9', vote);
        await opens(null);

        expect(await answer('k3Jd9')).not.toBe(LINK_TOKEN);
      });

      it('is sent when it holds a vote, which is edited', async () => {
        const cast = votes.cast('k3Jd9', vote);
        await opens(vote);
        expect(await answer('k3Jd9', 201, true)).toBe(LINK_TOKEN);
        await settle();
        const edit = httpTesting.expectOne(mine);
        expect(edit.request.method).toBe('PUT');
        edit.flush(vote);

        await expect(cast).resolves.toEqual({
          link: `/vote/k3Jd9/my-vote#t=${LINK_TOKEN}`,
          updated: false,
        });
      });

      it('is asked for too on a page that had read its vote before', async () => {
        await expect(reads(votes, vote)).resolves.toBe('voted');
        await expect(reads(votes, null, error)).resolves.toBe('unread');

        void votes.cast('k3Jd9', vote);
        await opens(null);

        expect(await answer('k3Jd9')).not.toBe(LINK_TOKEN);
      });

      it('is not sent while nothing tells what it opens', async () => {
        const cast = votes.cast('k3Jd9', vote);
        await opens(null, error);

        await expect(cast).rejects.toMatchObject({ status: 500 });
      });

      it('is asked for no more once read', async () => {
        await expect(reads(votes, ana)).resolves.toBe('listed');

        void votes.cast('k3Jd9', vote);

        expect(await answer('k3Jd9')).toBe(LINK_TOKEN);
      });
    });
  });

  describe('whether a cast replaced a vote the voter knew of', () => {
    const BROWSER_TOKEN = 'BBBBBBBBBBBBBBBBBBBBBB';

    it('is not for a first vote, even when a lost answer makes it edit', async () => {
      const votes = myVotes();
      const lost = votes.cast('k3Jd9', vote);
      await answer('k3Jd9', 0);
      await expect(lost).rejects.toBeDefined();

      const retried = votes.cast('k3Jd9', vote);
      await answer('k3Jd9', 201, true);
      await settle();
      httpTesting.expectOne(mine).flush(vote);

      await expect(retried).resolves.toHaveProperty('updated', false);
    });

    it('is when the page showed the stored vote', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', BROWSER_TOKEN);
      const votes = myVotes();
      const read = votes.stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush(vote);
      await read;

      const sent = votes.cast('k3Jd9', vote);
      await settle();
      httpTesting.expectOne(mine).flush(vote);

      await expect(sent).resolves.toHaveProperty('updated', true);
    });

    it('is when the voter typed the name of the browser’s vote behind an unknown link', async () => {
      localStorage.setItem('qando.voteToken.k3Jd9', BROWSER_TOKEN);
      const votes = myVotes();
      votes.claim('k3Jd9', 'gnBC8IU');
      const read = votes.stored('k3Jd9');
      await settle();
      httpTesting.expectOne(mine).flush({ name: 'Luis', votes: {} });
      await read;

      const sent = votes.cast('k3Jd9', vote);
      await settle();
      httpTesting.expectOne(mine).flush(vote);

      await expect(sent).resolves.toHaveProperty('updated', true);
    });

    it('is not for a new vote behind an unknown link', async () => {
      const votes = myVotes();
      votes.claim('k3Jd9', 'gnBC8IU');
      await votes.stored('k3Jd9');

      const sent = votes.cast('k3Jd9', vote);
      await answer('k3Jd9');

      await expect(sent).resolves.toHaveProperty('updated', false);
    });
  });

  describe('for the organizer', () => {
    const key = 'qando.voteToken.k3Jd9';
    const own = 'ownownownownownownowno';

    it('answers the vote this browser holds, with its token', async () => {
      localStorage.setItem(key, own);

      const held = myVotes().held('k3Jd9');
      const read = httpTesting.expectOne(mine);
      expect(read.request.headers.get('x-vote-token')).toBe(own);
      read.flush(vote);

      await expect(held).resolves.toEqual({ token: own, vote });
    });

    it('answers the vote sent on this page where the browser keeps nothing', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('refused');
      });
      const votes = myVotes();
      const sent = votes.cast('k3Jd9', vote);
      const token = await answer('k3Jd9');
      await sent;

      const held = votes.held('k3Jd9');
      httpTesting.expectOne(mine).flush(vote);

      await expect(held).resolves.toEqual({ token, vote });
    });

    it('answers none without a token, and asks nothing', async () => {
      await expect(myVotes().held('k3Jd9')).resolves.toBeNull();
    });

    it('answers none when the token holds no vote', async () => {
      localStorage.setItem(key, own);

      const held = myVotes().held('k3Jd9');
      httpTesting.expectOne(mine).flush(null, forbidden);

      await expect(held).resolves.toBeNull();
    });

    it('answers none when the token is of somebody on the event’s list who has not voted', async () => {
      localStorage.setItem(key, own);

      const held = myVotes().held('k3Jd9');
      httpTesting.expectOne(mine).flush({ name: 'Ana', votes: null });

      await expect(held).resolves.toBeNull();
    });

    it('fails when the vote cannot be read', async () => {
      localStorage.setItem(key, own);

      const held = myVotes().held('k3Jd9');
      httpTesting.expectOne(mine).flush(null, { status: 500, statusText: 'Error' });

      await expect(held).rejects.toMatchObject({ status: 500 });
    });

    it('knows the event of a private link opened on this page', () => {
      const votes = myVotes();
      votes.claim('k3Jd9', own);

      expect(votes.openedByLink('k3Jd9')).toBe(true);
      expect(votes.openedByLink('other')).toBe(false);
    });
  });
});
