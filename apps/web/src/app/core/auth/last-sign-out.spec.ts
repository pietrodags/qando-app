import { lastSignOut, rememberSignOut } from './last-sign-out';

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

  it('is none in a browser that refuses its storage', () => {
    for (const method of ['setItem', 'getItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
    }

    expect(() => {
      rememberSignOut();
    }).not.toThrow();
    expect(lastSignOut()).toBeNull();
  });
});
