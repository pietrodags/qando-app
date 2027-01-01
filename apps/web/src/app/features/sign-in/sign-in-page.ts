import {
  Component,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, validateStandardSchema } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  type SignInCodeBody,
  sendSignInCodeEndpoint,
  signInCodeBodySchema,
} from '@qando/contracts/auth';
import { ApiClient } from '../../core/api/api-client';
import { requestFailure, waiting } from '../../core/api/request-failure';
import { googleOffered } from '../../core/auth/google-offered';
import { returnTarget } from '../../core/auth/sign-in-return';
import { WholeNavigation } from '../../core/auth/whole-navigation';
import { Arrival } from '../../shared/ui/arrival';
import { Swap, Unfold } from '../../shared/ui/motion';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { PageFocus } from '../../shared/ui/page-focus';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { connectionRequestOf } from '../../core/auth/connection-request';
import { ContinueWithGoogle } from './continue-with-google';
import { SignInCode } from './sign-in-code';

interface SentCode {
  readonly email: string;
  readonly resendAfterSeconds: number;
}

@Component({
  selector: 'app-sign-in-page',
  imports: [
    Arrival,
    ContinueWithGoogle,
    FailureNotice,
    FormField,
    FormRoot,
    PrivacyLink,
    SignInCode,
    Swap,
    TranslocoPipe,
    Unfold,
  ],
  styleUrl: './sign-in-page.scss',
  templateUrl: './sign-in-page.html',
})
export class SignInPage {
  /** Bound by the router to the query parameter of this name. */
  readonly returnTo = input<string>();

  private readonly api = inject(ApiClient);
  private readonly router = inject(Router);
  private readonly browser = inject(WholeNavigation);
  private readonly pageFocus = inject(PageFocus);
  private readonly injector = inject(Injector);
  protected readonly connectionRequest = connectionRequestOf(
    inject(ActivatedRoute).snapshot.queryParamMap,
  );
  protected readonly withGoogle = googleOffered();
  protected readonly goingTo = computed<string>(() => returnTarget(this.returnTo()));
  /** Only read while the email is asked: the field is then on the page. */
  private readonly emailField = viewChild.required<ElementRef<HTMLInputElement>>('emailField');

  private readonly typed = signal<SignInCodeBody>({ email: '' });
  protected readonly invalid = signal(false);
  protected readonly sent = signal<SentCode | null>(null);

  private readonly sendError = signal<unknown>(null);
  protected readonly failure = requestFailure(this.sendError);

  protected readonly fields = form(
    this.typed,
    (path) => {
      validateStandardSchema(path, signInCodeBodySchema);
    },
    {
      submission: {
        action: () => this.send(),
        onInvalid: () => {
          // While a limit of requests lasts, the wait is all there is to say.
          if (waiting(this.failure())) return;
          this.sendError.set(null);
          this.invalid.set(true);
          this.emailField().nativeElement.focus();
        },
      },
    },
  );

  protected readonly sending = computed<boolean>(() => this.fields().submitting());

  protected readonly canSend = computed<boolean>(() => !this.sending() && !waiting(this.failure()));

  constructor() {
    // Unless a sign-in with Google that failed has it (`ContinueWithGoogle`).
    afterNextRender(() => {
      this.pageFocus.moveTo(this.emailField().nativeElement);
    });
  }

  /** The form sends only an email it found valid: `parse` does not throw. */
  private async send(): Promise<undefined> {
    if (waiting(this.failure())) return;
    this.sendError.set(null);
    const body = signInCodeBodySchema.parse(this.typed());
    try {
      const { resendAfterSeconds } = await this.api.send(sendSignInCodeEndpoint, {
        params: {},
        body,
      });
      this.sent.set({ email: body.email, resendAfterSeconds });
    } catch (error: unknown) {
      this.sendError.set(error);
    }
  }

  protected changeEmail(): void {
    this.sent.set(null);
    this.focusEmail();
  }

  protected signedIn(continueTo: string | undefined): void {
    if (continueTo !== undefined) {
      // Mostly an address of the API's, which the app's router does not serve; the consent page,
      // for a request gone stale, is loaded whole too.
      this.browser.replaceWith(continueTo);
      return;
    }
    void this.router.navigateByUrl(this.goingTo(), { replaceUrl: true });
  }

  private focusEmail(): void {
    afterNextRender(
      () => {
        this.emailField().nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
