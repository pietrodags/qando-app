import { Location } from '@angular/common';
import { EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
  provideRouter,
  withRouterConfig,
} from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { type TestResizeObserver, installResizeObserver } from '../../../test/resize-observer';
import {
  type ScrollingPage,
  installScrollingPage,
  removeScrollingPage,
} from '../../../test/scrolling-page';
import { providePageScroll } from './page-scroll';

const TALL = 1000;

describe('providePageScroll', () => {
  let page: ScrollingPage;
  let observer: TestResizeObserver;
  let router: Router;
  let location: Location;
  let slow: Promise<boolean>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    page = installScrollingPage(0);
    observer = installResizeObserver();
    await load();
  });

  afterEach(async () => {
    // Another navigation ends what still waits for the page to be tall enough.
    await follow('/end');
    observer.uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
    removeScrollingPage();
  });

  async function load(): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'refused', canActivate: [() => false], children: [] },
            { path: 'broken', loadChildren: () => Promise.reject(new Error('no connection')) },
            { path: 'slow', canActivate: [() => slow], children: [] },
            { path: 'sent-on', canActivate: [() => router.parseUrl('/first')], children: [] },
            { path: 'old-first', redirectTo: 'first' },
            { path: '**', children: [] },
          ],
          withRouterConfig({ resolveNavigationPromiseOnError: true }),
        ),
        providePageScroll(),
      ],
    });
    TestBed.inject(EnvironmentInjector);
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    location.replaceState('/first');
    page.scroll(70);
    router.initialNavigation();
    await vi.waitUntil(() => router.navigated);
  }

  async function follow(url: string): Promise<void> {
    await router.navigateByUrl(url);
  }

  /** The browser's "back" or "forward": the browser scrolls the page by itself once it has told. */
  async function go(steps: number): Promise<void> {
    const ended = firstValueFrom(
      router.events.pipe(
        filter((event) => event instanceof NavigationEnd || event instanceof NavigationSkipped),
      ),
    );
    location.historyGo(steps);
    page.scroll(555);
    await ended;
  }

  it("leaves the app's first page where the browser put it", () => {
    expect(page.scrolls()).toBe(0);
    expect(page.y()).toBe(70);
  });

  it('shows a page opened from a link from its top, at once', async () => {
    await follow('/second');

    expect(page.y()).toBe(0);
    expect(page.instant()).toBe(true);
  });

  it('shows the page of a redirection from its top', async () => {
    await follow('/second');
    page.scroll(300);

    await follow('/old-first');

    expect(page.y()).toBe(0);
  });

  it.each(['/first?from=a', '/first#block', '/first?from=a#block'])(
    'leaves the scroll as it is when only the query or the fragment changes (%s)',
    async (url) => {
      await follow(url);
      expect(page.y()).toBe(70);
      expect(location.path(true)).toBe(url);

      await follow('/first');
      expect(page.y()).toBe(70);
      expect(page.scrolls()).toBe(0);
    },
  );

  it('leaves the scroll as it is when the page asked for does not open', async () => {
    await follow('/refused');

    expect(page.scrolls()).toBe(0);
  });

  it('puts a page gone back to where it was left, and one gone forward to too', async () => {
    page.scroll(300);
    await follow('/second');
    page.scroll(120);

    await go(-1);
    observer.draw();
    expect(page.y()).toBe(300);
    expect(page.instant()).toBe(true);

    page.scroll(340);
    await go(1);
    observer.draw();
    expect(page.y()).toBe(120);

    await go(-1);
    observer.draw();
    expect(page.y()).toBe(340);
  });

  it('puts a page gone back to at its top when it was left there', async () => {
    page.scroll(0);
    await follow('/second');

    await go(-1);
    observer.draw();

    expect(page.y()).toBe(0);
  });

  it('puts a page never scrolled at its top when it is gone forward to', async () => {
    page.scroll(0);
    await follow('/second');

    await go(-1);
    await go(1);
    observer.draw();

    expect(page.y()).toBe(0);
  });

  it('takes the place of a page scrolled just before its link is pressed, the browser still to tell', async () => {
    page.scroll(300);
    page.reaches(250);
    await follow('/second');
    page.reaches(TALL);

    await go(-1);
    observer.draw();

    expect(page.y()).toBe(250);
  });

  it('takes the place of a page scrolled just before the browser goes back, still to tell', async () => {
    await follow('/second');
    page.scroll(300);
    page.reaches(250);
    await go(-1);
    page.reaches(TALL);

    await go(1);
    observer.draw();

    expect(page.y()).toBe(250);
  });

  it.each(['/first', '/'])(
    'keeps the place of a page the browser scrolls to a part of it before it tells (%s)',
    async (url) => {
      await follow(url);
      await follow(`${url}#block`);
      await go(-1);
      page.scroll(300);
      page.reaches(250);
      await go(1);
      page.reaches(TALL);
      await follow('/second');

      await go(-2);
      observer.draw();

      expect(page.y()).toBe(300);
    },
  );

  it('takes the place of a page scrolled just before the browser goes back to a part of another', async () => {
    await follow('/first#block');
    await follow('/second');
    page.scroll(300);
    page.reaches(250);
    await go(-1);
    page.reaches(TALL);

    await go(1);
    observer.draw();

    expect(page.y()).toBe(250);
  });

  it('keeps the place of each time a page was opened', async () => {
    page.scroll(300);
    await follow('/second');
    page.scroll(200);
    await follow('/first');
    page.scroll(40);
    await follow('/third');

    await go(-1);
    observer.draw();
    expect(page.y()).toBe(40);

    await go(-1);
    observer.draw();
    expect(page.y()).toBe(200);

    await go(-1);
    observer.draw();
    expect(page.y()).toBe(300);
  });

  it('finds the place of a page whose fragment changed while it was on', async () => {
    await follow('/first#block');
    page.scroll(300);
    await follow('/second');

    await go(-1);
    observer.draw();

    expect(page.y()).toBe(300);
  });

  it('keeps the places when the browser tells that the fragment changed too', async () => {
    await follow('/first#block');
    page.scroll(300);
    await follow('/second');
    page.scroll(120);

    const gone = go(-1);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await gone;
    observer.draw();
    expect(page.y()).toBe(300);

    window.dispatchEvent(new HashChangeEvent('hashchange'));
    page.scroll(340);
    await go(1);
    observer.draw();
    expect(page.y()).toBe(120);

    await go(-1);
    observer.draw();
    expect(page.y()).toBe(340);
  });

  it('keeps apart two pages of the history at the same address', async () => {
    page.scroll(300);
    await follow('/editor');
    await router.navigateByUrl('/first', { replaceUrl: true });
    page.scroll(200);

    await go(-1);
    page.scroll(120);
    await follow('/second');
    await go(-1);
    observer.draw();

    expect(page.y()).toBe(120);
  });

  it.each([null, { navigationId: 1 }])(
    'leaves to the browser a page whose place it does not know (%o)',
    async (state) => {
      location.replaceState('/first', '', state);
      await follow('/second');
      const scrolls = page.scrolls();

      await go(-1);
      observer.draw();

      expect(page.scrolls()).toBe(scrolls);
    },
  );

  it('takes no place for a page of the history from before the app was loaded again', async () => {
    const before: unknown = location.getState();
    vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(performance.timeOrigin + 1000);
    await load();
    page.scroll(300);
    await follow('/second');
    location.replaceState('/first', '', before);
    await follow('/third');
    const scrolls = page.scrolls();

    await go(-1);
    observer.draw();

    expect(page.scrolls()).toBe(scrolls);
  });

  it('shows from its top a page that another, gone back to, sends on to', async () => {
    await follow('/third');
    location.replaceState('/sent-on', '', location.getState());
    await follow('/second');
    page.scroll(120);

    await go(-1);
    expect(router.url).toBe('/first');
    expect(page.y()).toBe(0);

    await go(1);
    observer.draw();
    expect(page.y()).toBe(120);
  });

  it('gives the page sent on to nothing of where the other was left', async () => {
    await follow('/third');
    page.scroll(300);
    location.replaceState('/old-first', '', location.getState());
    await follow('/second');
    page.scroll(120);

    await go(-1);
    observer.draw();

    expect(router.url).toBe('/first');
    expect(page.y()).toBe(0);
  });

  it('shows from its top the page that shows, when another gone back to sends on to it', async () => {
    await follow('/third');
    page.scroll(300);
    location.replaceState('/old-first', '', location.getState());
    await follow('/first');
    page.scroll(120);

    await go(-1);
    observer.draw();

    expect(router.url).toBe('/first');
    expect(page.y()).toBe(0);
  });

  it.each(['', 'keydown'])(
    'keeps the place of a page gone back through before it was tall enough for it (%s)',
    async (input) => {
      await follow('/second');
      page.scroll(300);
      await follow('/third');
      page.reaches(0);
      await go(-1);
      observer.draw();
      expect(page.y()).toBe(0);

      window.dispatchEvent(new Event(input));
      await go(-1);
      page.reaches(TALL);
      await go(1);
      observer.draw();

      expect(page.y()).toBe(300);
    },
  );

  describe('a page gone back through on its way to its place, the browser still to tell of its scroll', () => {
    beforeEach(async () => {
      await follow('/second');
      page.scroll(300);
      await follow('/third');
      await go(-1);
      const untold = new AbortController();
      window.addEventListener(
        'scroll',
        (event) => {
          event.stopImmediatePropagation();
        },
        { capture: true, signal: untold.signal },
      );
      page.reaches(120);
      observer.draw();
      untold.abort();
      expect(page.y()).toBe(120);
    });

    async function backAndForward(): Promise<void> {
      await go(-1);
      page.reaches(TALL);
      await go(1);
      observer.draw();
    }

    it('keeps its place when a key stops it', async () => {
      window.dispatchEvent(new Event('keydown'));
      window.dispatchEvent(new Event('scroll'));
      await backAndForward();

      expect(page.y()).toBe(300);
    });

    it('takes the place the wheel leaves it at', async () => {
      page.reaches(80);
      window.dispatchEvent(new Event('wheel'));
      window.dispatchEvent(new Event('scroll'));
      await backAndForward();

      expect(page.y()).toBe(80);
    });
  });

  it('waits no more for a page when another at the same address is gone back to', async () => {
    await follow('/editor');
    await router.navigateByUrl('/first', { replaceUrl: true });
    page.scroll(300);
    await follow('/second');
    page.reaches(0);
    await go(-1);

    await go(-1);
    page.reaches(TALL);
    observer.draw();

    expect(page.y()).toBe(555);
  });

  it('takes the place where a page was as the next one opened, not as its link was pressed', async () => {
    let open = (): void => undefined;
    slow = new Promise((resolve) => {
      open = () => {
        resolve(true);
      };
    });
    page.scroll(300);
    const followed = follow('/slow');
    page.scroll(200);
    open();
    await followed;

    await go(-1);
    observer.draw();

    expect(page.y()).toBe(200);
  });

  it.each(['link', 'back'])(
    'takes the place of a page after another does not open (%s)',
    async (way) => {
      if (way === 'back') {
        await follow('/second');
        location.replaceState('/broken', '', location.getState());
        await follow('/first');
        const failed = firstValueFrom(
          router.events.pipe(filter((event) => event instanceof NavigationError)),
        );
        location.historyGo(-1);
        await failed;
      } else {
        await follow('/broken');
      }
      page.scroll(300);
      await follow('/third');

      await go(-1);
      observer.draw();

      expect(router.url).toBe('/first');
      expect(page.y()).toBe(300);
    },
  );

  it('keeps the place of a page not scrolled since another did not open', async () => {
    await follow('/second');
    page.scroll(300);
    await follow('/broken');

    await go(-1);
    await go(1);
    observer.draw();

    expect(page.y()).toBe(300);
  });

  describe('back on a page still too short for the place it was left at', () => {
    beforeEach(async () => {
      page.scroll(300);
      await follow('/second');
      page.reaches(0);
      await go(-1);
      observer.draw();
    });

    it('waits until what the page shows makes it tall enough', () => {
      page.reaches(120);
      observer.draw();
      expect(page.y()).toBe(120);

      page.reaches(TALL);
      observer.draw();
      expect(page.y()).toBe(300);
    });

    it('leaves the page to the person once it is there', () => {
      page.reaches(TALL);
      observer.draw();
      page.scroll(200);

      observer.draw();

      expect(page.y()).toBe(200);
    });

    it('counts as there a place a fraction of a pixel away, where the screen scrolls by fractions', () => {
      page.reaches(299.4);
      observer.draw();
      page.scroll(200);

      observer.draw();

      expect(page.y()).toBe(200);
    });

    it('waits for the last pixel', () => {
      page.reaches(299);
      observer.draw();

      page.reaches(TALL);
      observer.draw();

      expect(page.y()).toBe(300);
    });

    it.each(['touchstart', 'pointerdown', 'wheel', 'keydown'])(
      'leaves the page to the person at the first input (%s)',
      (input) => {
        document.body.dispatchEvent(new Event(input));

        page.reaches(TALL);
        observer.draw();

        expect(page.y()).toBe(0);
      },
    );

    it('stops waiting when another page is opened', async () => {
      await follow('/third');

      page.reaches(TALL);
      observer.draw();

      expect(page.y()).toBe(0);
    });

    it('stops waiting after a while', () => {
      vi.advanceTimersByTime(4999);
      page.reaches(120);
      observer.draw();
      expect(page.y()).toBe(120);

      vi.advanceTimersByTime(1);
      page.reaches(TALL);
      observer.draw();

      expect(page.y()).toBe(120);
    });
  });
});
