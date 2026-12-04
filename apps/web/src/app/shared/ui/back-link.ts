import { Component, type Signal, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationSkipped,
  Router,
  RouterLink,
  type UrlTree,
} from '@angular/router';
import { filter, map, startWith } from 'rxjs';

/** Where the history's state keeps the trail: the pages to go back to, the nearest first. */
const TRAIL = 'backTrail';

/** What a navigation carries in the history's state. */
export type CarriedState = Readonly<Record<string, unknown>>;

/** Where a back arrow goes: the page's address, and what to carry there for that page's own arrow. */
export interface BackStep {
  readonly url: string;
  readonly state: CarriedState;
}

export interface BackTrail {
  /** Where the page's back arrow goes; null when it was not opened from the page it would go to. */
  readonly back: BackStep | null;
  /** What a link from the page to one below it carries (its `state`), for that page to come back. */
  readonly onward: CarriedState;
}

/**
 * The way back of the page being built: call it while the page is built, its navigation still on. A
 * page below another shows its back arrow only when a link of that page opened it, carrying
 * `onward`. The trail travels in the history's state, so the arrow stays after a reload and when
 * the browser goes back or forward to the page. A signal: a page the router keeps through later
 * navigations (another event of its route) takes the trail of each.
 */
export function backTrail(): Signal<BackTrail> {
  const router = inject(Router);
  // Each navigation ended while the page is on is still on as it ends. The router does not open
  // the address it is on again, but another entry of the history has its own state; a link to the
  // page it is on leaves the history as it was.
  const ended = router.events.pipe(
    filter(
      (event) =>
        event instanceof NavigationEnd ||
        (event instanceof NavigationSkipped &&
          router.currentNavigation()?.trigger !== 'imperative'),
    ),
  );
  return toSignal(
    ended.pipe(
      startWith(null),
      map(() => trailOf(router)),
    ),
    {
      requireSync: true,
    },
  );
}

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

function trailIn(state: CarriedState | undefined): string[] {
  const trail: unknown = state?.[TRAIL];
  return Array.isArray(trail) && trail.every(isAppAddress) ? trail : [];
}

function isAppAddress(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');
}

/**
 * Put just before a title, in a card that is its containing block; the title keeps the room for it
 * (`room-for-back`).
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
  readonly to = input.required<BackStep>();
  /** What it says to a screen reader: the page it goes back to. */
  readonly label = input.required<string>();

  private readonly router = inject(Router);
  protected readonly address = computed<UrlTree>(() => this.router.parseUrl(this.to().url));
}
