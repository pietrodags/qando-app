import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, type Params, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, map } from 'rxjs';
import { Session } from '../auth/session';
import { signInFrom } from '../auth/sign-in-return';
import { AccountMenu } from './account-menu';

/**
 * Empty until it is known whether there is a session: "Entrar" never shows for a moment to someone
 * signed in.
 */
@Component({
  selector: 'app-account-corner',
  imports: [AccountMenu, RouterLink, TranslocoPipe],
  styleUrl: './account-corner.scss',
  templateUrl: './account-corner.html',
})
export class AccountCorner {
  private readonly router = inject(Router);
  protected readonly session = inject(Session);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly signInQuery = computed<Params>(() => signInFrom(this.url()));
}
