import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  type ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterOutlet,
  RoutesRecognized,
} from '@angular/router';
import { filter, map } from 'rxjs';
import { AppHeader } from './core/layout/app-header';
import { WavesBackground } from './core/layout/waves-background/waves-background';
import { Toast } from './shared/ui/toast';

/** A route with `ownFrame` in its data brings its own header and background. */
@Component({
  selector: 'app-root',
  imports: [AppHeader, RouterOutlet, Toast, WavesBackground],
  template: `
    @if (!ownFrame()) {
      <app-header />
    }
    <router-outlet />
    <app-toast />
    @if (!ownFrame()) {
      <app-waves-background />
    }
  `,
})
export class App {
  private readonly router = inject(Router);

  // The first page's route is already known while its code is downloaded: the app's frame does not
  // show meanwhile over a page that brings its own. Later, the page being left stays on screen
  // until the next one is there.
  protected readonly ownFrame = toSignal(
    this.router.events.pipe(
      filter(
        (event) =>
          event instanceof NavigationEnd ||
          (event instanceof RoutesRecognized && !this.router.navigated),
      ),
      map((event) =>
        bringsOwnFrame(
          event instanceof RoutesRecognized
            ? event.state.root
            : this.router.routerState.snapshot.root,
        ),
      ),
    ),
    { initialValue: false },
  );
}

function bringsOwnFrame(route: ActivatedRouteSnapshot): boolean {
  return route.firstChild ? bringsOwnFrame(route.firstChild) : route.data['ownFrame'] === true;
}
