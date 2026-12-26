import { TestBed } from '@angular/core/testing';
import { managementTokenSchema, signedInMark } from '@qando/contracts';
import { ManagementTokens } from './management-tokens';
import { removeSignedInMark } from './signed-in-mark';

/** A new instance, as after reloading the page or in another tab. */
function tokens(): ManagementTokens {
  return TestBed.runInInjectionContext(() => new ManagementTokens());
}

function refuseStorage(...methods: ('setItem' | 'getItem')[]): void {
  for (const method of methods) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
  }
}

describe('ManagementTokens', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('keeps one token per event, for every tab and after a reload', () => {
    tokens().keep('k3Jd9', 'token-of-cena');
    tokens().keep('Re0YV', 'token-of-cafe');

    expect(tokens().of('k3Jd9')).toBe('token-of-cena');
    expect(tokens().of('Re0YV')).toBe('token-of-cafe');
  });

  it('holds none for an event whose link this browser never opened', () => {
    tokens().keep('k3Jd9', 'token-of-cena');

    expect(tokens().of('Re0YV')).toBeNull();
  });

  it('replaces the token kept before for the event', () => {
    const page = tokens();
    page.keep('k3Jd9', 'old-token');
    page.keep('k3Jd9', 'new-token');

    expect(page.of('k3Jd9')).toBe('new-token');
    expect(tokens().of('k3Jd9')).toBe('new-token');
  });

  it('keeps the token on the page alone when the browser refuses its storage', () => {
    refuseStorage('setItem', 'getItem');
    const page = tokens();
    page.keep('k3Jd9', 'token-of-cena');

    expect(page.of('k3Jd9')).toBe('token-of-cena');
    expect(page.of('Re0YV')).toBeNull();
    expect(tokens().of('k3Jd9')).toBeNull();
  });

  it('forgets every token, also for the page that kept them', () => {
    const page = tokens();
    page.keep('k3Jd9', 'token-of-cena');
    page.keep('Re0YV', 'token-of-cafe');

    tokens().forgetStored();

    expect(page.of('k3Jd9')).toBeNull();
    expect(page.of('Re0YV')).toBeNull();
    expect(localStorage).toHaveLength(0);
  });

  it('forgets the tokens a page keeps alone, in a browser without storage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const page = tokens();
    page.keep('k3Jd9', 'token-of-cena');
    expect(page.of('k3Jd9')).toBe('token-of-cena');

    page.forgetInThisTab('expired');

    expect(page.of('k3Jd9')).toBeNull();
  });

  it('forgets nothing else the browser stores: a voter’s link stays', () => {
    localStorage.setItem('qando.voteToken.k3Jd9', 'vote-token');
    localStorage.setItem('qando.voteToken.k3Jd9.fromLink', 'vote-token');
    localStorage.setItem('other', 'value');
    tokens().keep('k3Jd9', 'token-of-cena');

    tokens().forgetStored();

    expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe('vote-token');
    expect(localStorage.getItem('qando.voteToken.k3Jd9.fromLink')).toBe('vote-token');
    expect(localStorage.getItem('other')).toBe('value');
    expect(localStorage).toHaveLength(3);
  });

  it('forgets the tokens it can when one cannot be removed', () => {
    const page = tokens();
    page.keep('k3Jd9', 'token-of-cena');
    page.keep('Re0YV', 'token-of-cafe');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    page.forgetStored();

    expect(localStorage).toHaveLength(1);
  });

  describe('of an event being created', () => {
    const cena = '{"title":"Cena de verano"}';
    const cafe = '{"title":"Café"}';
    const ana = 'ana@example.com';

    beforeEach(() => {
      document.cookie = `${signedInMark}=1; path=/`;
    });

    afterEach(() => {
      removeSignedInMark();
    });

    it('is a new one for each event', () => {
      const page = tokens();
      const first = page.toSend(cena, ana);

      expect(managementTokenSchema.safeParse(first).success).toBe(true);
      expect(page.toSend(cafe, ana)).not.toBe(first);
    });

    it('is the same while the same event is sent again, also after a reload', () => {
      const page = tokens();
      const first = page.toSend(cena, ana);

      expect(page.toSend(cena, ana)).toBe(first);
      expect(tokens().toSend(cena, ana)).toBe(first);
    });

    it('is a new one when another account sends the same event', () => {
      const page = tokens();

      expect(page.toSend(cena, ana)).not.toBe(page.toSend(cena, 'bea@example.com'));
    });

    it('is the same while the same event is sent again in a browser that refuses its storage', () => {
      refuseStorage('setItem', 'getItem');
      const page = tokens();

      expect(page.toSend(cena, ana)).toBe(page.toSend(cena, ana));
    });

    it('is a new one over what the browser holds broken', () => {
      sessionStorage.setItem('qando.sentEvent', '{');

      expect(managementTokenSchema.safeParse(tokens().toSend(cena, ana)).success).toBe(true);
    });

    it('is a new one once the event sent is forgotten, also after a reload', () => {
      const page = tokens();
      const first = page.toSend(cena, ana);

      page.forgetSent();

      expect(sessionStorage).toHaveLength(0);
      expect(tokens().toSend(cena, ana)).not.toBe(first);
      expect(page.toSend(cena, ana)).not.toBe(first);
    });

    it('is forgotten by a page that opens again once nobody is signed in', () => {
      const first = tokens().toSend(cena, ana);
      removeSignedInMark();

      const page = tokens();

      expect(sessionStorage).toHaveLength(0);
      expect(page.toSend(cena, ana)).not.toBe(first);
    });

    it('is of this tab alone until the event is created', () => {
      tokens().toSend(cena, ana);

      expect(localStorage).toHaveLength(0);
    });

    it('is kept once the event is created, for every tab', () => {
      const page = tokens();
      const token = page.toSend(cena, ana);

      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBe(token);
      expect(tokens().of('k3Jd9')).toBe(token);
    });

    it('is kept too when another event was sent meanwhile', () => {
      const page = tokens();
      const token = page.toSend(cena, ana);
      page.toSend(cafe, ana);

      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBe(token);
    });

    it.each([
      { end: 'signed-out', sentAgain: false },
      { end: 'expired', sentAgain: true },
    ] as const)(
      'is not kept when the answer comes once the session ended ($end), nor sent again unless it expired',
      ({ end, sentAgain }) => {
        const page = tokens();
        const token = page.toSend(cena, ana);

        page.forgetInThisTab(end);
        page.keepSent('k3Jd9', token);

        expect(page.of('k3Jd9')).toBeNull();
        expect(localStorage).toHaveLength(0);
        expect(page.toSend(cena, ana) === token).toBe(sentAgain);
      },
    );

    it('is not kept when the answer comes before it is heard that another tab signed out', () => {
      const page = tokens();
      const token = page.toSend(cena, ana);

      // The server's answer to a sign-out takes the mark away in every tab at once.
      removeSignedInMark();
      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBeNull();
    });
  });
});
