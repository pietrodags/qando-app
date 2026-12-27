import {
  Component,
  type ElementRef,
  Injector,
  type OutputEmitterRef,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form, validate } from '@angular/forms/signals';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { type PublicEvent, codeEmailSchema } from '@qando/contracts';
import { VOTER_NAME_MAX_LENGTH, isValidVoterName } from '@qando/domain';
import { type RequestFailure, waiting } from '../../core/api/request-failure';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { Swap, Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { capitalised, longDate } from './display';
import type { EmailFailure, EmailShown } from './voter-email';

export type VoteNotice =
  | 'alreadyVoted'
  | 'unknownLink'
  | 'optionsChanged'
  /** The email just confirmed has a vote. */
  | 'emailVoted'
  /** A vote was refused: its email is confirmed no more. */
  | 'emailLost';

const ALERTS: Partial<Record<VoteNotice, { readonly key: string; readonly warns: boolean }>> = {
  optionsChanged: { key: 'vote.optionsChanged', warns: true },
  emailVoted: { key: 'vote.byEmail.found', warns: false },
  emailLost: { key: 'vote.byEmail.lost', warns: true },
};

const EMAIL_FAILURE_KEYS = {
  code: {
    failed: 'signIn.email.notSent',
    limited: 'signIn.tooManyCodes',
    wait: 'signIn.tooManyCodesWait',
  },
  confirmation: {
    failed: 'vote.byEmail.notConfirmed',
    limited: 'common.rateLimited.message',
    wait: 'signIn.code.rateLimited',
  },
} as const;

/** From this width the keyboard no longer covers the page, so the name field takes the cursor. */
const AUTOFOCUS_QUERY = '(min-width: 650px)';

@Component({
  selector: 'app-vote-welcome',
  imports: [CharacterLimit, FailureNotice, FormField, PrivacyLink, Swap, TranslocoPipe, Unfold],
  styleUrl: './vote-welcome.scss',
  templateUrl: './vote-welcome.html',
})
export class VoteWelcome {
  readonly event = input.required<PublicEvent>();
  readonly name = model('');
  /** Null in an event that does not ask for it. */
  readonly email = input<EmailShown | null>(null);
  readonly emailFailure = input<EmailFailure | null>(null);
  readonly emailTyped = output<string>();
  /** The voter asks to give another email than the one read, or than the vote kept has. */
  readonly otherEmail = output();
  readonly choose = output();
  readonly quickVote = output();
  readonly sending = input(false);
  readonly quickVoteFailure = input<RequestFailure | null>(null);
  readonly notice = input<VoteNotice | null>(null);

  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly emailField = viewChild<ElementRef<HTMLInputElement>>('emailField');
  private readonly injector = inject(Injector);
  private readonly pageFocus = inject(PageFocus);
  private readonly locale = inject(TranslocoService).getActiveLang();

  protected readonly organizer = computed(() =>
    capitalised(this.event().organizerName, this.locale),
  );

  protected readonly hasTimes = computed(() =>
    this.event().options.some((option) => option.time !== null),
  );

  protected readonly deadline = computed(() => longDate(this.event().deadline, this.locale));

  protected readonly voterName = form(this.name, (path) => {
    validate(path, ({ value }) => (isValidVoterName(value()) ? null : { kind: 'voterName' }));
  });

  protected readonly nameLimit = VOTER_NAME_MAX_LENGTH;

  protected readonly ALERTS = ALERTS;
  protected readonly emailState = computed<string>(() => {
    const email = this.email();
    if (email === null) return 'unasked';
    return email.kind === 'read' && email.confirmed ? 'confirmed' : email.kind;
  });
  protected readonly emailFailureKeys = computed(
    () => EMAIL_FAILURE_KEYS[this.emailFailure()?.of ?? 'code'],
  );
  protected readonly emailRefused = signal(false);

  protected readonly canVote = computed(() => {
    const email = this.email();
    return (
      !this.sending() &&
      !waiting(this.quickVoteFailure()) &&
      !waiting(this.emailFailure()?.failure ?? null) &&
      (this.event().voterIdentity === 'anonymous' || this.voterName().valid()) &&
      (email?.kind !== 'field' || email.email.trim() !== '')
    );
  });

  constructor() {
    afterNextRender(() => {
      if (window.matchMedia(AUTOFOCUS_QUERY).matches)
        this.pageFocus.moveTo(this.nameField()?.nativeElement);
    });
  }

  focusEmail(): void {
    this.emailField()?.nativeElement.focus();
  }

  protected typed(event: Event): void {
    this.emailRefused.set(false);
    this.emailTyped.emit((event.target as HTMLInputElement).value);
  }

  protected changeEmail(): void {
    this.otherEmail.emit();
    this.focusOnceRendered(() => this.emailField());
  }

  protected voteAsAnother(): void {
    this.otherEmail.emit();
    this.focusOnceRendered(() => this.nameField());
  }

  protected press(way: OutputEmitterRef<void>): void {
    const email = this.email();
    if (email?.kind === 'field' && !codeEmailSchema.safeParse(email.email).success) {
      this.emailRefused.set(true);
      this.focusOnceRendered(() => this.emailField());
      return;
    }
    way.emit();
  }

  private focusOnceRendered(field: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(
      () => {
        field()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
