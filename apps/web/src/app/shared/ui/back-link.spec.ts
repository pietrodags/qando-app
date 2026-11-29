import { Location, PlatformLocation } from '@angular/common';
import { MockPlatformLocation } from '@angular/common/testing';
import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RedirectCommand, Router, type Routes, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { literalValues } from '../../../styles/token-usage';
import { BackLink, backTrail } from './back-link';
import linkStyles from './back-link.scss' with { loader: 'text' };

/** Any page of the app: its way back, its arrow when it has one. */
@Component({
  imports: [BackLink],
  template: `
    @if (trail().back; as back) {
      <app-back-link [to]="back" label="Volver" />
    }
  `,
})
class Page {
  readonly trail = backTrail();
}

/** One route per page, as in the app: a page opened from another is a new one. */
function pages(): Routes {
  return ['my-events', 'manage/:eventId', 'results/:resultsId', 'privacy'].map((path) => ({
    path,
    component: Page,
  }));
}

describe('backTrail', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(pages())] });
    harness = await RouterTestingHarness.create();
  });

  function router(): Router {
    return TestBed.inject(Router);
  }

  function page(): Page {
    return harness.routeDebugElement?.componentInstance as Page;
  }

  /** Opens a page as a link of the app does, carrying what it is given. */
  async function open(url: string, state?: Readonly<Record<string, unknown>>): Promise<Page> {
    await router().navigateByUrl(url, state === undefined ? {} : { state });
    harness.fixture.detectChanges();
    return page();
  }

  /** The page's arrow, when it shows one. */
  function arrow(): HTMLAnchorElement | null {
    return (harness.fixture.nativeElement as HTMLElement).querySelector('app-back-link a');
  }

  async function followArrow(): Promise<Page> {
    arrow()!.click();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();
    return page();
  }

  it('styles itself only with design tokens', () => {
    expect(literalValues(linkStyles)).toEqual([]);
  });

  it('has no way back on a page opened with nothing to go back to', async () => {
    await open('/my-events');
    await open('/manage/k3Jd9');

    expect(page().trail().back).toBeNull();
    expect(arrow()).toBeNull();
  });

  it('goes back to the page whose link opened it, named by its label', async () => {
    const list = await open('/my-events');
    await open('/manage/k3Jd9', list.trail().onward);

    expect(arrow()?.getAttribute('href')).toBe('/my-events');
    expect(arrow()?.getAttribute('aria-label')).toBe('Volver');
    expect(arrow()?.textContent.trim()).toBe('');
  });

  it('keeps the way back of the page it goes back to', async () => {
    const list = await open('/my-events');
    const manage = await open('/manage/k3Jd9', list.trail().onward);
    await open('/results/Qw7p2', manage.trail().onward);

    expect(arrow()?.getAttribute('href')).toBe('/manage/k3Jd9');
    await followArrow();
    expect(router().url).toBe('/manage/k3Jd9');
    expect(arrow()?.getAttribute('href')).toBe('/my-events');
    await followArrow();
    expect(router().url).toBe('/my-events');
    expect(arrow()).toBeNull();
  });

  it('goes back to a page that had no way back, which then shows none', async () => {
    const manage = await open('/manage/k3Jd9');
    await open('/results/Qw7p2', manage.trail().onward);

    await followArrow();

    expect(router().url).toBe('/manage/k3Jd9');
    expect(arrow()).toBeNull();
  });

  it('keeps it when the page opens with the app, as on a reload, which brings the last state back', async () => {
    const list = await open('/my-events');
    await open('/manage/k3Jd9', list.trail().onward);
    const browser = TestBed.inject(PlatformLocation);
    const entry = { url: browser.pathname, state: browser.getState() };

    // The app starts again on the same entry of the browser's history, its state kept.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(pages()),
        {
          provide: PlatformLocation,
          useFactory: () => {
            const reloaded = new MockPlatformLocation();
            reloaded.replaceState(entry.state, '', entry.url);
            return reloaded;
          },
        },
      ],
    });
    harness = await RouterTestingHarness.create();
    router().initialNavigation();
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(router().url).toBe('/manage/k3Jd9');
    expect(arrow()?.getAttribute('href')).toBe('/my-events');
  });

  it('keeps it when the browser comes back to the page through the history', async () => {
    // As the app does when it starts: the browser's back and forward move the router.
    router().setUpLocationChangeListener();
    const list = await open('/my-events');
    await open('/manage/k3Jd9', list.trail().onward);
    await open('/privacy');

    TestBed.inject(Location).back();
    // The browser tells of the move in a later task.
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(router().url).toBe('/manage/k3Jd9');
    expect(arrow()?.getAttribute('href')).toBe('/my-events');
  });

  it('follows each address the page the router keeps shows, as when the history jumps between events', async () => {
    router().setUpLocationChangeListener();
    const list = await open('/my-events');
    const fromTheList = list.trail().onward;
    const shown = await open('/manage/a');

    // The router keeps the page for another event of the same route.
    const kept = await open('/manage/b', fromTheList);
    expect(kept).toBe(shown);
    expect(arrow()?.getAttribute('href')).toBe('/my-events');
    expect(kept.trail().onward).toEqual({ backTrail: ['/manage/b', '/my-events'] });

    TestBed.inject(Location).back();
    // The browser tells of the move in a later task.
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(router().url).toBe('/manage/a');
    expect(arrow()).toBeNull();
    expect(kept.trail().onward).toEqual({ backTrail: ['/manage/a'] });
  });

  it('follows the history to another entry of the same address, which the router does not open again', async () => {
    router().setUpLocationChangeListener();
    const location = TestBed.inject(Location);
    /** The browser moves through its history, and tells of it in a later task. */
    const go = async (steps: number): Promise<void> => {
      location.historyGo(steps);
      await new Promise((resolve) => setTimeout(resolve));
      await harness.fixture.whenStable();
      harness.fixture.detectChanges();
    };
    // From the wizard, then from the list.
    await open('/manage/a');
    const list = await open('/my-events');
    await open('/manage/a', list.trail().onward);

    await go(-2);
    expect(router().url).toBe('/manage/a');
    expect(arrow()).toBeNull();

    await go(2);
    expect(router().url).toBe('/manage/a');
    expect(arrow()?.getAttribute('href')).toBe('/my-events');
  });

  it('keeps it when a link opens the page it is on again, which leaves the history as it was', async () => {
    const list = await open('/my-events');
    await open('/manage/a', list.trail().onward);

    await open('/manage/a');

    expect(arrow()?.getAttribute('href')).toBe('/my-events');
  });

  it('has none on the page a pasted link opens, also over the same page opened from the list', async () => {
    // As the management link does: its token taken, the page opens again without it.
    router().resetConfig([
      {
        path: 'manage/:eventId',
        component: Page,
        runGuardsAndResolvers: 'always',
        canActivate: [
          ({ params, fragment }) =>
            fragment === null ||
            new RedirectCommand(
              inject(Router).createUrlTree(['/manage', String(params['eventId'])]),
              { replaceUrl: true },
            ),
        ],
      },
      ...pages(),
    ]);
    router().setUpLocationChangeListener();
    const list = await open('/my-events');
    const shown = await open('/manage/a', list.trail().onward);

    // Pasted in the address bar: the browser adds an entry of its own, with no state.
    history.pushState(null, '', '/manage/a#t=Zx8');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
    harness.fixture.detectChanges();

    expect(page()).toBe(shown);
    expect(router().url).toBe('/manage/a');
    expect(arrow()).toBeNull();
  });

  it.each([
    ['its fragment', '/manage/a#t=Zx8'],
    ['its query', '/manage/a?from=email'],
  ])('follows a navigation of the page that changes only %s', async (_what, url) => {
    const list = await open('/my-events');
    const shown = await open('/manage/a', list.trail().onward);

    const kept = await open(url);

    expect(kept).toBe(shown);
    expect(arrow()).toBeNull();
  });

  it('carries the address the page ended on, after its redirects', async () => {
    router().resetConfig([{ path: 'old', redirectTo: '/my-events' }, ...pages()]);
    const list = await open('/old');
    await open('/manage/k3Jd9', list.trail().onward);

    expect(arrow()?.getAttribute('href')).toBe('/my-events');
  });

  it.each([
    ['nothing of the trail', { notice: 'votedMeanwhile' }],
    ['a trail that is no list', { backTrail: '/my-events' }],
    ['a trail with something else than addresses', { backTrail: [42] }],
    ['an address outside the app', { backTrail: ['https://example.com/'] }],
    ['an address of another site, without its scheme', { backTrail: ['//example.com/'] }],
    ['a trail with a valid address after an invalid one', { backTrail: ['my-events', '/'] }],
  ])('has no way back when the navigation carries %s', async (_what, state) => {
    await open('/manage/k3Jd9', state);

    expect(page().trail().back).toBeNull();
  });

  it('keeps what else the navigation carries out of what its links carry', async () => {
    const manage = await open('/manage/k3Jd9', { notice: 'votedMeanwhile' });

    expect(Object.keys(manage.trail().onward)).toEqual(['backTrail']);
  });
});
