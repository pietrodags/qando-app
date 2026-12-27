import { signedInMark } from '@qando/contracts';
import { lastSignOut, rememberSignOut, setSignOutAsked, signOutAsked } from './last-sign-out';

describe('lastSignOut', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('is none in a browser where nobody signed out', () => {
    expect(lastSignOut()).toBeNull();
  });

  it('is another one after each sign-out, the same until the next', () => {
    rememberSignOut();
    const first = lastSignOut();
    expect(first).toMatch(/^[\w-]{22}$/);
    expect(lastSignOut()).toBe(first);

    rememberSignOut();

    expect(lastSignOut()).toMatch(/^[\w-]{22}$/);
    expect(lastSignOut()).not.toBe(first);
  });

  it('is asked until it is done or said not to be', () => {
    expect(signOutAsked()).toBe(false);

    setSignOutAsked(true);
    expect(signOutAsked()).toBe(true);
    expect(lastSignOut()).toBeNull();

    setSignOutAsked(false);
    expect(signOutAsked()).toBe(false);

    setSignOutAsked(true);
    rememberSignOut();
    expect(signOutAsked()).toBe(false);
  });

  it('is asked for the sign-in of then, also once its mark is gone, and for no other', () => {
    document.cookie = `${signedInMark}=ana-signed-in; path=/`;
    setSignOutAsked(true);
    expect(signOutAsked()).toBe(true);

    document.cookie = `${signedInMark}=luis-signed-in; path=/`;
    expect(signOutAsked()).toBe(false);

    document.cookie = `${signedInMark}=; path=/; max-age=0`;
    expect(signOutAsked()).toBe(true);
  });

  it('is none in a browser that refuses its storage', () => {
    for (const method of ['setItem', 'getItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
    }

    expect(() => {
      rememberSignOut();
      setSignOutAsked(true);
      setSignOutAsked(false);
    }).not.toThrow();
    expect(lastSignOut()).toBeNull();
    expect(signOutAsked()).toBe(false);
  });
});
