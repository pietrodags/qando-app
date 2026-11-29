import { Component, type Signal, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationSkipped,
  Router,
  RouterLink,
  type UrlTree,
} from '@angular/router';
import { combineLatest, filter, map, merge } from 'rxjs';

/** Where the history's state keeps the trail: the pages to go back to, the nearest first. */
const TRAIL = 'backTrail';

/** What a navigation carries in the history's state. */
export type CarriedState = Readonly<Record<string, unknown>>;

/** Where a back arrow goes: the page's address, and what to carry there for that page's own arrow. */
export interface BackStep {
  readonly url: string;
  readonly state: CarriedState;
}

/** The way back of a page, read from the navigation that opened it. */
export interface BackTrail {
  /** Where the page's back arrow goes; null when it was not opened from the page it would go to. */
  readonly back: BackStep | null;
  /** What a link from the page to one below it carries (its `state`), for that page to come back. */
  readonly onward: CarriedState;
}

/**
 * The way back of the page being built, and of each address it shows after. A page below another
 * (an event's management under the list of events, its results under its management) shows its
 * back arrow only when a link of that page opened it, carrying `onward`. The trail travels in the
 * history's state, so the arrow stays after a reload and when the browser goes back or forward to
 * the page, and the arrow carries the rest of it, so the page it goes back to keeps its own. The
 * router keeps a page for another address of its route (another event, as when the history jumps
 * from one to another): the trail is then the one of the navigation to that address; and when the
 * browser's history moves to another entry of the address on, the one of that entry. Called while
 * the page is built, while its navigation is still on.
 */
export function backTrail(): Signal<BackTrail> {
  const router = inject(Router);
  const route = inject(ActivatedRoute);
  // Each address the page shows comes with its navigation, still on while the route changes.
  const shown = combineLatest([route.url, route.queryParams, route.fragment]);
  // The router does not open the address it is on again, but an entry of the history has its own
  // state; a link to the page it is on leaves the history as it was.
  const sameAddressEntry = router.events.pipe(
    filter(
      (event) =>
        event instanceof NavigationSkipped && router.currentNavigation()?.trigger !== 'imperative',
    ),
  );
  return toSignal(merge(shown, sameAddressEntry).pipe(map(() => trailOf(router))), {
    requireSync: true,
  });
}

/** The way back the navigation on, or the last one, carries. */
function trailOf(router: Router): BackTrail {
  const navigation = router.currentNavigation();
  const trail = trailIn(navigation?.extras.state);
  const here =
    navigation === null
      ? router.url
      : router.serializeUrl(navigation.finalUrl ?? navigation.extractedUrl);
  const [up, ...further] = trail;
  return {
    back: up === undefined ? null : { url: up, state: { [TRAIL]: further } },
    onward: { [TRAIL]: [here, ...trail] },
  };
}

/** The trail a navigation carries: addresses of the app only, or none at all. */
function trailIn(state: CarriedState | undefined): string[] {
  const trail: unknown = state?.[TRAIL];
  return Array.isArray(trail) && trail.every(isAppAddress) ? trail : [];
}

function isAppAddress(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');
}

/**
 * The back arrow, a `<` that goes back to the page above, carrying the rest of its trail. Put
 * just before a title, it stands at the left edge of the card it is in (the card its containing
 * block), one line high in the title's text, so its arrow is in the middle of the title's first
 * line, with a finger's room to press it; the title keeps the room for it (`room-for-back`).
 */
@Component({
  selector: 'app-back-link',
  imports: [RouterLink],
  styleUrl: './back-link.scss',
  template: `
    <a [routerLink]="address()" [state]="to().state" [attr.aria-label]="label()">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <!-- Heroicons outline: chevron-left -->
        <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
      </svg>
    </a>
  `,
})
export class BackLink {
  /** Where it goes. */
  readonly to = input.required<BackStep>();
  /** What it says to a screen reader: the page it goes back to. */
  readonly label = input.required<string>();

  private readonly router = inject(Router);
  protected readonly address = computed<UrlTree>(() => this.router.parseUrl(this.to().url));
}
