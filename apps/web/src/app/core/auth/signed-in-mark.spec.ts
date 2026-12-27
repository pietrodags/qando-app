import { TestBed } from '@angular/core/testing';
import type { CanMatchFn } from '@angular/router';
import { signedInMark } from '@qando/contracts';
import { changeSignedInMark, currentSignIn, unmarkedOnly } from './signed-in-mark';

describe('unmarkedOnly', () => {
  function matches(): ReturnType<CanMatchFn> {
    return TestBed.runInInjectionContext(() =>
      unmarkedOnly({}, [], {} as Parameters<CanMatchFn>[2]),
    );
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('leaves a page to a browser with no cookies', () => {
    expect(matches()).toBe(true);
  });

  it.each([`${signedInMark}=x_-1`, `a=b; ${signedInMark}=x_-1`, `${signedInMark}=x_-1; a=b`])(
    'keeps it from a browser that the server says is signed in: %s',
    (cookies) => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(cookies);

      expect(matches()).toBe(false);
      expect(currentSignIn()).toBe('x_-1');
    },
  );

  it.each([`other.${signedInMark}=1`, `${signedInMark}.other=1`, `a=${signedInMark}`])(
    'takes no other cookie for that: %s',
    (cookies) => {
      vi.spyOn(document, 'cookie', 'get').mockReturnValue(cookies);

      expect(matches()).toBe(true);
      expect(currentSignIn()).toBeNull();
    },
  );
});

describe('changeSignedInMark', () => {
  afterEach(() => {
    document.cookie = `${signedInMark}=; path=/; max-age=0`;
  });

  it('leaves the browser marked, as for another sign-in', () => {
    document.cookie = `${signedInMark}=ana-signed-in; path=/`;

    changeSignedInMark();

    expect(currentSignIn()).toMatch(/^[\w-]{22}$/);
  });

  it('marks no browser that was not', () => {
    changeSignedInMark();

    expect(currentSignIn()).toBeNull();
  });
});
