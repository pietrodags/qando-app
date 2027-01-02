import {
  Component,
  type ElementRef,
  Injector,
  type OutputEmitterRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField, form, readonly, validate } from '@angular/forms/signals';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { codeEmailSchema } from '@qando/contracts/auth';
import { type PublicEvent } from '@qando/contracts/public-events';
import { VOTER_NAME_MAX_LENGTH, isValidVoterName } from '@qando/domain';
import { type RequestFailure, waiting } from '../../core/api/request-failure';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { Swap, Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { capitalised } from './display';
import { VoteIntro } from './vote-intro';
import type { EmailFailure, EmailShown } from './voter-email';

export type VoteNotice =
  | 'alreadyVoted'
  | 'unknownLink'
  | 'optionsChanged'
  | 'emailVoted'
  /** The vote of the account signed in, known as the page opens. */
  | 'accountVoted'
  /** A vote was refused: its email is confirmed no more. */
  | 'emailLost';

const NOTICE_KEYS: Record<VoteNotice, string> = {
  alreadyVoted: 'vote.welcome.alreadyVoted',
  unknownLink: 'vote.welcome.unknownLink',
  optionsChanged: 'vote.optionsChanged',
  emailVoted: 'vote.byEmail.found',
  accountVoted: 'vote.byEmail.found',
  emailLost: 'vote.byEmail.lost',
};

/** In answer to what the voter sent; the rest are there as the page opens. */
const ALERTS: ReadonlySet<VoteNotice> = new Set(['optionsChanged', 'emailVoted', 'emailLost']);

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
  imports: [
    CharacterLimit,
    FailureNotice,
    FormField,
    PrivacyLink,
    Swap,
    TranslocoPipe,
    Unfold,
    VoteIntro,
  ],
  styleUrl: './vote-welcome.scss',
  templateUrl: './vote-welcome.html',
})
export class VoteWelcome {
  readonly event = input.required<PublicEvent>();
  readonly name = model('');
  /** The voter's name on the event's list of who votes: it is read in place of `name`'s field. */
  readonly listedAs = input<string | null>(null);
  /** Null in an event that does not ask for it. */
  readonly email = input<EmailShown | null>(null);
  readonly emailFailure = input<EmailFailure | null>(null);
  readonly emailTyped = output<string>();
  readonly otherEmail = output();
  readonly signOut = output();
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

  protected readonly voterName = form(this.name, (path) => {
    validate(path, ({ value }) => (isValidVoterName(value()) ? null : { kind: 'voterName' }));
  });
  private readonly emailText = linkedSignal<string>(() => {
    const email = this.email();
    return email?.kind === 'field' ? email.email : '';
  });
  protected readonly voterEmail = form(this.emailText, (path) => {
    validate(path, ({ value }) =>
      codeEmailSchema.safeParse(value()).success ? null : { kind: 'voterEmail' },
    );
    readonly(path, { when: () => this.sending() });
  });

  protected readonly nameLimit = VOTER_NAME_MAX_LENGTH;

  protected readonly NOTICE_KEYS = NOTICE_KEYS;
  protected readonly ALERTS = ALERTS;
  protected readonly emailState = computed<string>(() => {
    const email = this.email();
    if (email === null) return 'unasked';
    return email.kind === 'account' && email.voted ? 'account-voted' : email.kind;
  });
  protected readonly emailFailureKeys = computed(
    () => EMAIL_FAILURE_KEYS[this.emailFailure()?.of ?? 'code'],
  );
  protected readonly emailRefused = signal(false);

  protected readonly canVote = computed(() => {
    return (
      !this.sending() &&
      !waiting(this.quickVoteFailure()) &&
      !waiting(this.emailFailure()?.failure ?? null) &&
      (this.event().voterIdentity === 'anonymous' ||
        this.listedAs() !== null ||
        this.voterName().valid()) &&
      (this.email()?.kind !== 'field' || this.emailText().trim() !== '')
    );
  });

  constructor() {
    afterNextRender(() => {
      if (window.matchMedia(AUTOFOCUS_QUERY).matches)
        this.pageFocus.moveTo(this.nameField()?.nativeElement);
    });
    // The name's field is drawn anew with the email's: whoever is writing in it goes on in the new.
    effect(() => {
      this.emailState();
      const field = untracked(this.nameField)?.nativeElement;
      if (field === document.activeElement) this.focusOnceRendered(() => this.nameField());
    });
  }

  focusEmail(): void {
    this.emailField()?.nativeElement.focus();
  }

  /** Only while the focus is free (`PageFocus`). */
  focusFirstEmpty(): void {
    const field = this.name() === '' ? this.nameField() : this.emailField();
    this.pageFocus.moveTo(field?.nativeElement);
  }

  protected emailChanged(): void {
    this.emailRefused.set(false);
    this.emailTyped.emit(this.emailText());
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
    if (this.email()?.kind === 'field' && !this.voterEmail().valid()) {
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
