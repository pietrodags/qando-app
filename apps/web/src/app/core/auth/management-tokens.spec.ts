import { TestBed } from '@angular/core/testing';
import { managementTokenSchema } from '@qando/contracts';
import { signedInMark } from '@qando/contracts/auth';
import { rememberSignOut } from './last-sign-out';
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
    tokens().claim('k3Jd9', 'token-of-cena-de-verano');
    tokens().claim('Re0YV', 'token-of-cafe-con-leche');

    expect(tokens().of('k3Jd9')).toBe('token-of-cena-de-verano');
    expect(tokens().of('Re0YV')).toBe('token-of-cafe-con-leche');
  });

  it('holds none for an event whose link this browser never opened', () => {
    tokens().claim('k3Jd9', 'token-of-cena-de-verano');

    expect(tokens().of('Re0YV')).toBeNull();
  });

  it('replaces the token kept before for the event', () => {
    const page = tokens();
    page.claim('k3Jd9', 'old-token-of-the-dinner');
    page.claim('k3Jd9', 'new-token-of-the-dinner');

    expect(page.of('k3Jd9')).toBe('new-token-of-the-dinner');
    expect(tokens().of('k3Jd9')).toBe('new-token-of-the-dinner');
  });

  it.each([
    ['cut short', 'token-of-cena'],
    ['empty', ''],
    ['with characters no token has', 'token-of-cena-de-verano='],
  ])('takes no token %s from a link, and keeps the one held before', (_name, broken) => {
    const page = tokens();
    page.claim('k3Jd9', 'token-of-cena-de-verano');

    page.claim('k3Jd9', broken);

    expect(page.of('k3Jd9')).toBe('token-of-cena-de-verano');
    expect(page.claims()).toBe(1);
  });

  it('counts the links taken, for a page that shows their event', () => {
    const page = tokens();
    expect(page.claims()).toBe(0);

    page.claim('k3Jd9', 'token-of-cena-de-verano');
    page.claim('k3Jd9', 'token-of-cena-de-verano');

    expect(page.claims()).toBe(2);
  });

  it('keeps the token on the page alone when the browser refuses its storage', () => {
    refuseStorage('setItem', 'getItem');
    const page = tokens();
    page.claim('k3Jd9', 'token-of-cena-de-verano');

    expect(page.of('k3Jd9')).toBe('token-of-cena-de-verano');
    expect(page.of('Re0YV')).toBeNull();
    expect(tokens().of('k3Jd9')).toBeNull();
  });

  it('forgets every token, also for the page that kept them', () => {
    const page = tokens();
    page.claim('k3Jd9', 'token-of-cena-de-verano');
    page.claim('Re0YV', 'token-of-cafe-con-leche');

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
    page.claim('k3Jd9', 'token-of-cena-de-verano');
    expect(page.of('k3Jd9')).toBe('token-of-cena-de-verano');

    page.forgetInThisTab();

    expect(page.of('k3Jd9')).toBeNull();
  });

  it('forgets nothing else the browser stores: a voter’s link stays', () => {
    localStorage.setItem('qando.voteToken.k3Jd9', 'vote-token');
    localStorage.setItem('qando.voteToken.k3Jd9.fromLink', 'vote-token');
    localStorage.setItem('other', 'value');
    tokens().claim('k3Jd9', 'token-of-cena-de-verano');

    tokens().forgetStored();

    expect(localStorage.getItem('qando.voteToken.k3Jd9')).toBe('vote-token');
    expect(localStorage.getItem('qando.voteToken.k3Jd9.fromLink')).toBe('vote-token');
    expect(localStorage.getItem('other')).toBe('value');
    expect(localStorage).toHaveLength(3);
  });

  it('forgets the tokens it can when one cannot be removed', () => {
    const page = tokens();
    page.claim('k3Jd9', 'token-of-cena-de-verano');
    page.claim('Re0YV', 'token-of-cafe-con-leche');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    page.forgetStored();

    expect(localStorage).toHaveLength(1);
  });

  it('takes away the token an earlier version left in the tab', () => {
    sessionStorage.setItem('qando.sentEvent', '{"token":"token-of-cena"}');

    tokens();

    expect(sessionStorage).toHaveLength(0);
  });

  it('opens in a browser that refuses to take anything away', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    expect(() => tokens()).not.toThrow();
  });

  describe('of an event being created', () => {
    const cena = 'dR4fT0fC3n4D3v3r4n0_-1-cena';
    const cafe = 'dR4fT0fC3n4D3v3r4n0_-1-cafe';

    function signedInAs(mark: string): void {
      document.cookie = `${signedInMark}=${mark}; path=/`;
    }

    beforeEach(() => {
      signedInAs('ana-signed-in');
    });

    afterEach(() => {
      removeSignedInMark();
    });

    it('is a new one for each event', () => {
      const page = tokens();
      const first = page.toSend(cena);

      expect(managementTokenSchema.safeParse(first).success).toBe(true);
      expect(page.toSend(cafe)).not.toBe(first);
    });

    it('is the same while the same event is sent again', () => {
      const page = tokens();

      expect(page.toSend(cena)).toBe(page.toSend(cena));
    });

    it('is a new one when the same event is sent from another sign-in', () => {
      const page = tokens();
      const first = page.toSend(cena);

      signedInAs('bea-signed-in');

      expect(page.toSend(cena)).not.toBe(first);
    });

    it('is a new one once the event sent is forgotten', () => {
      const page = tokens();
      const first = page.toSend(cena);

      page.forgetSent();

      expect(page.toSend(cena)).not.toBe(first);
    });

    it('is nowhere in the browser until the event is created', () => {
      tokens().toSend(cena);

      expect(localStorage).toHaveLength(0);
      expect(sessionStorage).toHaveLength(0);
    });

    it('is kept once the event is created, for every tab', () => {
      const page = tokens();
      const token = page.toSend(cena);

      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBe(token);
      expect(tokens().of('k3Jd9')).toBe(token);
    });

    it('is kept too when another event was sent meanwhile', () => {
      const page = tokens();
      const token = page.toSend(cena);
      page.toSend(cafe);

      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBe(token);
    });

    it('is not kept when the answer comes once the session ended, nor sent again', () => {
      const page = tokens();
      const token = page.toSend(cena);

      page.forgetInThisTab();
      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBeNull();
      expect(localStorage).toHaveLength(0);
      expect(page.toSend(cena)).not.toBe(token);
    });

    it.each([
      { since: 'nobody else signed in', then: () => undefined },
      {
        since: 'somebody else signed in',
        then: () => {
          signedInAs('bea-signed-in');
        },
      },
    ])(
      'is not kept when the answer comes before it is heard that another tab signed out, $since',
      ({ then }) => {
        const page = tokens();
        const token = page.toSend(cena);

        removeSignedInMark();
        then();
        page.keepSent('k3Jd9', token);

        expect(page.of('k3Jd9')).toBeNull();
        expect(page.claims()).toBe(0);
      },
    );

    it('is not kept when a sign-out was asked meanwhile, whatever became of it', () => {
      const page = tokens();
      const token = page.toSend(cena);

      rememberSignOut();
      page.keepSent('k3Jd9', token);

      expect(page.of('k3Jd9')).toBeNull();
      expect(page.toSend(cena)).not.toBe(token);
    });

    it('is kept when the sign-out was asked before', () => {
      rememberSignOut();
      const page = tokens();

      page.keepSent('k3Jd9', page.toSend(cena));

      expect(page.of('k3Jd9')).not.toBeNull();
    });

    it('is not kept in a browser with no mark, nor one never sent', () => {
      const page = tokens();
      page.keepSent('Re0YV', 'token-of-cafe-con-leche');
      removeSignedInMark();
      page.keepSent('k3Jd9', page.toSend(cena));

      expect(page.of('Re0YV')).toBeNull();
      expect(page.of('k3Jd9')).toBeNull();
    });
  });
});
