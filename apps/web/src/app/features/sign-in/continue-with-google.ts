import { Location, NgOptimizedImage } from '@angular/common';
import {
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { googleEmailNotVouched, googleSignInEndpoint, googleSignInFailed } from '@qando/contracts';
import { ApiClient } from '../../core/api/api-client';
import { requestFailure, waiting } from '../../core/api/request-failure';
import { WholeNavigation } from '../../core/auth/whole-navigation';
import { FailureNotice } from '../../shared/ui/failure-notice';

/** Past it the browser was kept from leaving, and the button can be pressed again. */
const LEAVING_LIMIT_MS = 10_000;

/**
 * The button, what it says when the sign-in fails, also once back from Google, and the words it
 * holds, which lead to the email under it. The page gives it its width and, as `gap`, the room over
 * those words, and leaves it out where `googleOffered` is false.
 */
@Component({
  selector: 'app-continue-with-google',
  imports: [FailureNotice, NgOptimizedImage, TranslocoPipe],
  styleUrl: './continue-with-google.scss',
  templateUrl: './continue-with-google.html',
  host: { '(window:pageshow)': 'shownAgain($event)' },
})
export class ContinueWithGoogle {
  /** The page of qando to go on at once signed in, unless there is a `connectionRequest`. */
  readonly returnTo = input.required<string>();
  readonly connectionRequest = input<string>();

  private readonly api = inject(ApiClient);
  private readonly browser = inject(WholeNavigation);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  private readonly notice = viewChild.required<ElementRef<HTMLElement>>('notice');

  private readonly error = signal<unknown>(this.cameBackWith());
  protected readonly failure = requestFailure(this.error);
  /** Kept as the error goes: the notice still shows it while it folds away. */
  protected readonly failedKey = linkedSignal<unknown, string>({
    source: this.error,
    computation: (error, previous) => {
      if (error === null && previous) return previous.value;
      return error === googleEmailNotVouched ? 'signIn.google.notVouched' : 'signIn.google.failed';
    },
  });

  private readonly leaving = signal(false);
  private leavingLimit: ReturnType<typeof setTimeout> | undefined;
  protected readonly off = computed<boolean>(() => this.leaving() || waiting(this.failure()));

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.leavingLimit);
    });
    if (this.error() === null) return;
    afterNextRender(() => {
      const notice = this.notice().nativeElement;
      notice.focus({ preventScroll: true });
      notice.scrollIntoView({ block: 'center' });
    });
  }

  protected async start(): Promise<void> {
    if (this.off()) return;
    this.error.set(null);
    this.leaving.set(true);
    try {
      const { continueTo } = await this.api.send(googleSignInEndpoint, {
        params: {},
        body: {
          from: this.location.path(),
          returnTo: this.returnTo(),
          connectionRequest: this.connectionRequest(),
        },
      });
      if (this.destroyRef.destroyed) return;
      this.browser.open(continueTo);
      this.leavingLimit = setTimeout(() => {
        this.leaving.set(false);
      }, LEAVING_LIMIT_MS);
    } catch (error: unknown) {
      this.error.set(error);
      this.leaving.set(false);
    }
  }

  /**
   * The browser may go back to the page as it was left: without the session opened since, and with
   * the event that may have been created since still to be sent.
   */
  protected shownAgain({ persisted }: PageTransitionEvent): void {
    if (persisted) this.browser.reload();
  }

  /** Taken off the address, so that loading the page again does not say it again. */
  private cameBackWith(): string | null {
    const fragment = this.location.path(true).split('#')[1];
    if (fragment !== googleSignInFailed && fragment !== googleEmailNotVouched) return null;
    this.location.replaceState(this.location.path(), '', this.location.getState());
    return fragment;
  }
}
