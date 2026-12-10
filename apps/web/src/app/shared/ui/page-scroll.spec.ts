import { Location } from '@angular/common';
import { EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router, provideRouter } from '@angular/router';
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

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    page = installScrollingPage(0);
    observer = installResizeObserver();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'refused', canActivate: [() => false], children: [] },
          { path: 'sent-on', canActivate: [() => router.parseUrl('/first')], children: [] },
          { path: 'old-first', redirectTo: 'first' },
          { path: '**', children: [] },
        ]),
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
  });

  afterEach(() => {
    // What is left waiting for the page to grow ends with another navigation.
    TestBed.resetTestingModule();
    observer.uninstall();
    vi.restoreAllMocks();
    vi.useRealTimers();
    removeScrollingPage();
  });

  async function follow(url: string): Promise<void> {
    await router.navigateByUrl(url);
  }

  /** The browser's "back" or "forward": the browser scrolls the page by itself once it has told. */
  async function go(steps: -1 | 1): Promise<void> {
    const ended = firstValueFrom(
      router.events.pipe(filter((event) => event instanceof NavigationEnd)),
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

  it('keeps the place left when the browser, the page scrolled, tells that the fragment changed too', async () => {
    await follow('/first#block');
    await follow('/second');
    page.scroll(120);

    const gone = go(-1);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await gone;
    await go(1);
    observer.draw();

    expect(page.y()).toBe(120);
  });

  it.each([null, { navigationId: 99 }])(
    'leaves to the browser a page whose history it did not see (%o)',
    async (state) => {
      location.replaceState('/first', '', state);
      await follow('/second');
      const scrolls = page.scrolls();

      await go(-1);
      observer.draw();

      expect(page.scrolls()).toBe(scrolls);
    },
  );

  it('takes no place of another page for one whose history it did not see', async () => {
    const firstPage: unknown = location.getState();
    page.scroll(300);
    await follow('/second');
    location.replaceState('/other', '', firstPage);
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

    await go(-1);

    expect(router.url).toBe('/first');
    expect(page.y()).toBe(0);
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
