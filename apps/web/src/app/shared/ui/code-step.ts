import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  type ElementRef,
  Injector,
  type Signal,
  type TemplateRef,
  type WritableSignal,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, disabled, form, readonly } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';
import { codeExpiredSchema, tooManyAttemptsSchema, wrongCodeSchema } from '@qando/contracts/auth';
import { requestFailure, waiting } from '../../core/api/request-failure';
import { secondsUntil } from '../../core/api/wait';
import { FailureNotice } from './failure-notice';
import { Swap, Unfold } from './motion';

export interface CodeActions {
  /**
   * Uses the code: resolves once it was right and its work is done (the page may be leaving);
   * rejects with the API's error otherwise. A 400 answer whose body is a wrong, expired or void
   * code is a refusal of the code; any other failure is a check without an answer.
   */
  use(code: string): Promise<void>;
  /**
   * Sends a new code, replacing the last one: resolves with the seconds until another may be asked.
   */
  send(): Promise<number>;
}

/** What a page asks in the code step itself once the code was right. */
export interface CodeFollowUp {
  /** Translation key of what the line under the field then says. */
  readonly saidKey: string;
  /**
   * Takes the place of the lines about another code: one element, with `appSwap`, or it comes with
   * no motion.
   */
  readonly asked: TemplateRef<unknown>;
}

type Refusal =
  | { readonly kind: 'wrong'; readonly attemptsLeft: number; readonly code: string }
  | { readonly kind: 'expired' }
  | { readonly kind: 'tooManyAttempts' };

type Outcome = Refusal | { readonly kind: 'unanswered'; readonly error: unknown };

const CODE_LENGTH = 6;

@Component({
  selector: 'app-code-step',
  imports: [FailureNotice, FormField, FormRoot, NgTemplateOutlet, Swap, TranslocoPipe, Unfold],
  styleUrl: './code-step.scss',
  host: { '[class.dialog]': "look() === 'dialog'" },
  templateUrl: './code-step.html',
})
export class CodeStep {
  /** The email the code was sent to, as the API took it. */
  readonly email = input.required<string>();
  /** The seconds to wait, from now, before a new code can be asked. */
  readonly resendAfterSeconds = input.required<number>();
  readonly actions = input.required<CodeActions>();
  readonly headingLevel = input<1 | 2>(2);
  /**
   * Translation key of the line under the field until a check: what its last digit does. Without
   * one its room is kept, empty.
   */
  readonly hintKey = input<string>();
  readonly checkingKey = input.required<string>();
  readonly followUp = input<CodeFollowUp | null>(null);
  readonly look = input<'page' | 'dialog'>('page');

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected readonly code = signal('');
  private readonly checks = signal(false);
  /** The code is being checked, or was right. */
  readonly checking: Signal<boolean> = this.checks.asReadonly();
  private readonly outcome = signal<Outcome | null>(null);

  protected readonly refusal = computed<Refusal | null>(() => {
    const outcome = this.outcome();
    return outcome === null || outcome.kind === 'unanswered' ? null : outcome;
  });

  protected readonly checkFailure = requestFailure(() => {
    const outcome = this.outcome();
    return outcome?.kind === 'unanswered' ? outcome.error : null;
  });

  protected readonly isVoid = computed<boolean>(() => {
    const kind = this.outcome()?.kind;
    return kind === 'expired' || kind === 'tooManyAttempts';
  });

  protected readonly canRetry = computed<boolean>(
    () => this.code().length === CODE_LENGTH && !waiting(this.checkFailure()) && !this.sending(),
  );

  protected readonly showsHint = computed<boolean>(() => !this.checks() && this.outcome() === null);

  private readonly sending = signal(false);
  private readonly sendError = signal<unknown>(null);
  protected readonly sendFailure = requestFailure(this.sendError);

  private readonly resendAt: WritableSignal<number> = linkedSignal<number, number>({
    source: this.resendAfterSeconds,
    computation: (seconds) => Date.now() + seconds * 1000,
  });

  protected readonly resendWait = secondsUntil(() => this.resendAt());

  /** Not while a code is being checked: its answer would be told of the new code. */
  protected readonly canSend = computed<boolean>(
    () =>
      !this.sending() && !this.checks() && this.resendWait() === 0 && !waiting(this.sendFailure()),
  );

  private readonly sendNew = viewChild<ElementRef<HTMLButtonElement>>('sendNew');

  protected readonly fields = form(
    this.code,
    (path) => {
      readonly(path, { when: () => this.checks() });
      disabled(path, { when: () => this.isVoid() });
    },
    {
      submission: {
        action: () => {
          this.check();
          return Promise.resolve(undefined);
        },
      },
    },
  );

  constructor() {
    afterNextRender(() => {
      this.field().nativeElement.focus();
    });
  }

  protected typed(): void {
    const field = this.field().nativeElement;
    const digits = field.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
    field.value = digits;
    this.code.set(digits);
    this.check();
  }

  /** A code the API already refused as wrong is not sent again: it would only spend another try. */
  protected check(): void {
    const code = this.code();
    const outcome = this.outcome();
    if (
      code.length !== CODE_LENGTH ||
      this.checks() ||
      this.sending() ||
      this.isVoid() ||
      waiting(this.checkFailure()) ||
      (outcome?.kind === 'wrong' && outcome.code === code)
    ) {
      return;
    }
    this.checks.set(true);
    this.actions()
      .use(code)
      .catch((error: unknown) => {
        this.outcome.set(refusalOf(error, code) ?? { kind: 'unanswered', error });
        this.checks.set(false);
        if (this.isVoid()) {
          this.code.set('');
          // The field goes off under the cursor: it moves to the way out.
          this.focusOnceRendered(() => this.sendNew());
        }
      });
  }

  protected sendCode(): void {
    if (!this.canSend()) return;
    this.sending.set(true);
    this.sendError.set(null);
    this.actions()
      .send()
      .then(
        (resendAfterSeconds) => {
          this.resendAt.set(Date.now() + resendAfterSeconds * 1000);
          this.outcome.set(null);
          this.code.set('');
          this.focusOnceRendered(() => this.field());
        },
        (error: unknown) => {
          this.sendError.set(error);
        },
      )
      .finally(() => {
        this.sending.set(false);
      });
  }

  private focusOnceRendered(target: () => ElementRef<HTMLElement> | undefined): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(
      () => {
        target()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}

function refusalOf(error: unknown, code: string): Refusal | null {
  if (!(error instanceof HttpErrorResponse) || error.status !== 400) return null;
  const wrong = wrongCodeSchema.safeParse(error.error);
  if (wrong.success) return { kind: 'wrong', attemptsLeft: wrong.data.error.attemptsLeft, code };
  if (codeExpiredSchema.safeParse(error.error).success) return { kind: 'expired' };
  if (tooManyAttemptsSchema.safeParse(error.error).success) return { kind: 'tooManyAttempts' };
  return null;
}
