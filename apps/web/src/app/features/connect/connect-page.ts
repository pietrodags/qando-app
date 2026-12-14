import {
  Component,
  DestroyRef,
  type ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ConnectingApplication } from '@qando/contracts';
import { type RequestFailure, requestFailure, told, waiting } from '../../core/api/request-failure';
import { connectionRequestOf } from '../../core/auth/connection-request';
import { Session } from '../../core/auth/session';
import { WholeNavigation } from '../../core/auth/whole-navigation';
import { Arrival } from '../../shared/ui/arrival';
import { AssistantName } from '../../shared/ui/assistant-name';
import { ErrorState } from '../../shared/ui/error-state';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { Unfold } from '../../shared/ui/motion';
import { GiveWay } from '../../shared/ui/give-way';
import { LoadingState } from '../../shared/ui/loading-state';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { ConnectionConsent, type NothingToAllow } from './connection-consent';

type Asked =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'named';
      readonly request: string;
      readonly application: ConnectingApplication;
    }
  | { readonly kind: 'expired' }
  /**
   * The answer is given, and handed to an application installed on the computer at `returnTo`: the
   * browser stays here, and hands the same answer again if the application did not open, never
   * another (a "Cancelar" after a "Permitir" would tell the application it was refused while the
   * allowance stays).
   */
  | {
      readonly kind: 'handed';
      readonly application: ConnectingApplication;
      readonly returnTo: string;
    }
  /**
   * `error` is null when the API named the application but the app's own question about the session
   * failed or found none: that error is not kept.
   */
  | { readonly kind: 'failed'; readonly error: unknown };

type Shown =
  | Exclude<Asked, { readonly kind: 'named' }>
  | {
      readonly kind: 'consent';
      readonly request: string;
      readonly application: ConnectingApplication;
      readonly email: string;
    };

@Component({
  selector: 'app-connect-page',
  imports: [
    Arrival,
    AssistantName,
    ErrorState,
    FailureNotice,
    GiveWay,
    LoadingState,
    PrivacyLink,
    RouterLink,
    TranslocoPipe,
    Unfold,
  ],
  styleUrl: './connect-page.scss',
  templateUrl: './connect-page.html',
})
export class ConnectPage {
  private readonly consent = inject(ConnectionConsent);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly browser = inject(WholeNavigation);

  private readonly request = connectionRequestOf(this.route.snapshot.queryParamMap);

  /**
   * Starts as `expired`, what a page opened without a request shows: `load` then changes nothing.
   */
  private readonly asked = signal<Asked>({ kind: 'expired' });

  /**
   * The consent names the account the session holds now, not the one it held when the page loaded:
   * the answer is taken for that account, whichever tab signed it in. Without one any more (signed
   * out from another tab) no card shows: the page is on its way to the sign-in page.
   */
  protected readonly shown = computed<Shown>(() => {
    const asked = this.asked();
    if (asked.kind !== 'named') return asked;
    const email = this.session.account()?.email;
    return email === undefined ? { kind: 'loading' } : { ...asked, kind: 'consent', email };
  });

  protected readonly sending = signal(false);
  private readonly sendError = signal<unknown>(null);
  protected readonly failure = requestFailure(this.sendError);
  /** Null when nothing is told of it, for its box to fold with the room over it. */
  protected readonly failureShown = computed<RequestFailure | null>(() => told(this.failure()));
  protected readonly canAnswer = computed<boolean>(
    () => !this.sending() && !waiting(this.failure()),
  );

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private left = false;
  private leaving = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.left = true;
    });
    effect(() => {
      // The session ended, or the question about it failed: `load` learns which.
      if (this.asked().kind === 'named' && !this.session.account()) {
        untracked(() => void this.load());
      }
    });
    afterRenderEffect(() => {
      this.heading()?.nativeElement.focus({ preventScroll: true });
    });
    void this.load();
  }

  protected async load(): Promise<void> {
    const request = this.request;
    if (request === undefined) return;
    const loading: Asked = { kind: 'loading' };
    this.asked.set(loading);
    const learned = await this.learn(request);
    // An answer given meanwhile settles what the page shows: what was learned is dropped, so the
    // consent never comes back after it.
    if (this.asked() !== loading) return;
    if (learned === 'signed-out') await this.signIn();
    else this.asked.set(learned);
  }

  private async learn(request: string): Promise<Asked | 'signed-out'> {
    let application: ConnectingApplication | NothingToAllow;
    try {
      application = await this.consent.application(request);
    } catch (error: unknown) {
      return { kind: 'failed', error };
    }
    if (application === 'expired') return { kind: 'expired' };
    if (application === 'signed-out') return 'signed-out';
    // The API named the application to a session; whose it is, the app's session knows.
    const known = await this.session.signedIn();
    return known ? { kind: 'named', request, application } : { kind: 'failed', error: null };
  }

  protected async answer(
    asked: Extract<Shown, { kind: 'consent' }>,
    allow: boolean,
  ): Promise<void> {
    if (!this.canAnswer()) return;
    this.sending.set(true);
    this.sendError.set(null);
    try {
      const outcome = await this.consent.answer(asked.request, allow);
      if (outcome === 'expired') {
        this.asked.set({ kind: 'expired' });
      } else if (outcome === 'signed-out') {
        await this.signIn();
      } else {
        this.browser.replaceWith(outcome.returnTo);
        // The buttons stay off while the browser leaves for a page.
        if (!outcome.stays) return;
        const { application } = asked;
        this.asked.set({ kind: 'handed', application, returnTo: outcome.returnTo });
      }
    } catch (error: unknown) {
      this.sendError.set(error);
    }
    this.sending.set(false);
  }

  protected handAgain(returnTo: string): void {
    this.browser.replaceWith(returnTo);
  }

  private async signIn(): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    // The header learns the session has gone.
    await this.session.refresh();
    // Gone elsewhere meanwhile (the logo, the menu): the person's choice stands.
    if (this.left) return;
    await this.router.navigate(['/sign-in'], {
      queryParams: this.route.snapshot.queryParams,
      replaceUrl: true,
    });
  }
}
