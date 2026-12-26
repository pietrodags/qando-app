import { Location } from '@angular/common';
import {
  Component,
  type ElementRef,
  Injector,
  type WritableSignal,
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
import { FormField, FormRoot, form, submit, validate } from '@angular/forms/signals';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import {
  createEventEndpoint,
  sendSignInCodeEndpoint,
  signInCodeBodySchema,
  type SignedInAccount,
} from '@qando/contracts';
import {
  NOTE_MAX_LENGTH,
  type ProposedOption,
  closesAfterFirstOption,
  countCharacters,
  firstOptionDay,
  organizerNameProblem,
  suggestedDeadline,
} from '@qando/domain';
import { ApiClient } from '../../core/api/api-client';
import { apiError } from '../../core/api/api-resource';
import { newCapabilityToken } from '../../core/api/capability-token';
import { type RequestFailure, requestFailure, told, waiting } from '../../core/api/request-failure';
import { googleOffered } from '../../core/auth/google-offered';
import { ManagementTokens } from '../../core/auth/management-tokens';
import { Session } from '../../core/auth/session';
import { markedSignedIn } from '../../core/auth/signed-in-mark';
import { type CalendarWords, calendarWords } from '../../shared/ui/calendar-words';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { Swap, SwapFoot, Unfold } from '../../shared/ui/motion';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { Switch } from '../../shared/ui/switch';
import { Toaster } from '../../shared/ui/toast';
import { Tooltip } from '../../shared/ui/tooltip';
import { ContinueWithGoogle, takeGoogleFailure } from '../sign-in/continue-with-google';
import { SignInCode } from '../sign-in/sign-in-code';
import { type DateSelection, proposedOptions } from './date-selection';
import { DeadlineField } from './deadline-field';
import { OrganizerNameField } from './organizer-name-field';
import { today } from './today';
import type { EventDetails } from './wizard-draft';

export interface EventEnding {
  /** The deadline the organizer chose, `YYYY-MM-DD`; `null` while it is the suggested one. */
  readonly deadline: string | null;
  readonly note: string;
  readonly anonymous: boolean;
  /** Asked without a session only: the sign-in code goes to it. */
  readonly email: string;
}

export const NO_ENDING: EventEnding = { deadline: null, note: '', anonymous: false, email: '' };

export interface CodeWait {
  readonly email: string;
  /** When another code may be asked, in milliseconds since the epoch. */
  readonly resendAt: number;
  readonly sessionExpired: boolean;
}

/**
 * Sending the same event again repeats the token, so an answer lost on the way leaves one event; an
 * event that has changed since is another event, with a token of its own.
 */
export interface SentEvent {
  readonly token: string;
  readonly body: string;
}

export interface CreatedEvent {
  readonly participationId: string;
  /** `YYYY-MM-DD`. */
  readonly deadline: string;
  /** Trimmed, as the event keeps it. */
  readonly title: string;
}

@Component({
  selector: 'app-wizard-finish',
  imports: [
    CharacterLimit,
    ContinueWithGoogle,
    DeadlineField,
    FailureNotice,
    FormField,
    FormRoot,
    OrganizerNameField,
    PrivacyLink,
    SignInCode,
    Swap,
    SwapFoot,
    Switch,
    Tooltip,
    TranslocoPipe,
    Unfold,
  ],
  styleUrl: './wizard-finish.scss',
  templateUrl: './wizard-finish.html',
  host: {
    '(keydown.escape)': 'helpOpen.set(false)',
    '(document:click)': 'clicked($event)',
  },
})
export class WizardFinish {
  readonly details = model.required<EventDetails>();
  readonly selection = input.required<DateSelection>();
  readonly step = input.required<number>();
  readonly ending = model.required<EventEnding>();
  readonly sent = model.required<SentEvent | null>();
  readonly code = model.required<CodeWait | null>();
  readonly back = output();
  /** `true` when a send starts, the event's or a sign-in code's; `false` when it ends. */
  readonly sending = output<boolean>();
  readonly created = output<CreatedEvent>();

  private readonly api = inject(ApiClient);
  private readonly tokens = inject(ManagementTokens);
  private readonly session = inject(Session);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);
  private readonly injector = inject(Injector);
  private readonly location = inject(Location);
  private readonly words: CalendarWords = calendarWords(this.transloco.getActiveLang());
  protected readonly account = this.session.account;
  private readonly nobodySignedIn = computed<boolean>(
    () => !this.account() && (this.session.answered() || !markedSignedIn()),
  );
  /**
   * The page Google leads back to would offer to sign in once more. Not once the question got no
   * answer: the email is then the way to go on.
   */
  protected readonly waitsForAccount = computed<boolean>(
    () => this.account() === undefined && !this.nobodySignedIn(),
  );
  private readonly accountName = computed<string>(() => this.session.settledName().trim());
  private readonly asksName = computed<boolean>(
    () => !!this.account() && this.accountName() === '',
  );
  /**
   * The name typed is being given to the account: the step stays as it is until the event is
   * created, or has failed.
   */
  private readonly naming = signal(false);
  protected readonly nameFieldShown = computed<boolean>(
    () => this.asksName() || (!!this.account() && this.naming()),
  );
  protected readonly nameRead = computed<string>(() => (this.naming() ? '' : this.accountName()));
  protected readonly withGoogle = googleOffered();
  protected readonly noteMax = NOTE_MAX_LENGTH;

  /** The account whose name is asked: another one starts anew. */
  private readonly asked = computed<string | null>(() =>
    this.nameFieldShown() ? (this.account()?.email ?? null) : null,
  );
  protected readonly nameTyped = computed<string>(() => {
    const { organizerName, nameFor } = this.details();
    return nameFor === this.account()?.email ? organizerName : '';
  });
  protected readonly nameRefused: WritableSignal<boolean> = linkedSignal<string | null, boolean>({
    source: this.asked,
    computation: () => false,
  });
  protected readonly emailRefused = signal(false);

  private readonly nameWrong = computed<boolean>(
    () => this.asksName() && organizerNameProblem(this.nameTyped()) !== undefined,
  );
  private readonly noAddress = computed<boolean>(
    () => !signInCodeBodySchema.safeParse({ email: this.ending().email }).success,
  );
  private readonly emailWrong = computed<boolean>(() => this.nobodySignedIn() && this.noAddress());

  protected readonly fields = form(
    this.ending,
    (path) => {
      validate(path, () => (this.nameWrong() ? { kind: 'name' } : null));
      validate(path.email, () => (this.emailWrong() ? { kind: 'email' } : null));
    },
    {
      submission: {
        action: () => this.send(),
        onInvalid: () => {
          this.refuse();
        },
      },
    },
  );

  protected readonly busy = computed<boolean>(() => this.fields().submitting());
  protected readonly failed = signal(false);
  private readonly codeError = signal<unknown>(null);
  private readonly codeFailure = requestFailure(this.codeError);
  /**
   * The wait of the code that has just signed in an account without a name: its step stays to ask
   * for it, for as long as it is asked. Not in `code`, which the page keeps over a reload.
   */
  protected readonly codeRight: WritableSignal<CodeWait | null> = linkedSignal<
    string | null,
    CodeWait | null
  >({ source: this.asked, computation: () => null });
  protected readonly codeShown = computed<CodeWait | null>(() => this.code() ?? this.codeRight());
  /** Null when nothing is told of it, for its box to fold. */
  protected readonly codeFailureShown = computed<RequestFailure | null>(() =>
    told(this.codeFailure()),
  );
  /** As of when `codeShown` last changed: not a countdown. */
  protected readonly secondsToResend = computed<number>(() => {
    const wait = this.codeShown();
    return wait ? Math.max(0, Math.ceil((wait.resendAt - Date.now()) / 1000)) : 0;
  });
  protected readonly helpOpen = signal(false);

  private readonly firstDay = signal<string>(today());
  private readonly options = computed<ProposedOption[]>(() => proposedOptions(this.selection()));
  protected readonly deadline = computed<string>(
    () => this.ending().deadline ?? suggestedDeadline(this.options(), this.firstDay()),
  );
  protected readonly afterFirst = computed<{ weekday: string; day: string } | null>(() => {
    const first = firstOptionDay(this.options());
    if (first === null || !closesAfterFirstOption(this.deadline(), this.options())) return null;
    return {
      weekday: this.words.weekday(first),
      day: this.words.dayOfMonth(first, this.firstDay()),
    };
  });
  /** Trimmed, as `CharacterLimit` counts it. */
  protected readonly noteCount = computed<number>(() => countCharacters(this.ending().note.trim()));

  private readonly createButton = viewChild<ElementRef<HTMLButtonElement>>('create');
  private readonly createNamedButton = viewChild<ElementRef<HTMLButtonElement>>('createNamed');
  private readonly infoButton = viewChild<ElementRef<HTMLButtonElement>>('info');
  private readonly emailField = viewChild<ElementRef<HTMLInputElement>>('emailField');
  private readonly nameField = viewChild(OrganizerNameField);
  private readonly noteField = viewChild<ElementRef<HTMLTextAreaElement>>('noteField');

  /**
   * Unfolded at first when the page holds a note; a note typed or emptied later neither unfolds nor
   * folds it.
   */
  protected readonly noteOpen: WritableSignal<boolean> = linkedSignal<EventEnding, boolean>({
    source: this.ending,
    computation: (ending, previous) => previous?.value ?? ending.note !== '',
  });

  constructor() {
    // What the step asks depends on who is signed in: a session whose question went unanswered
    // when the app started is asked again now, not only once "Crear" is pressed.
    void this.session.signedIn();
    // Signed in another way: the event needs no code, neither one waited for nor one not sent.
    effect(() => {
      if (!this.account()) return;
      untracked(() => {
        if (this.code()) this.code.set(null);
        this.codeError.set(null);
        // The button that would tell it is not there: it would, late, once signed out.
        takeGoogleFailure(this.location);
      });
    });
  }

  protected choose(deadline: string): void {
    this.ending.update((ending) => ({ ...ending, deadline }));
  }

  protected setName(organizerName: string): void {
    const nameFor = this.account()?.email ?? '';
    this.details.update((details) => ({ ...details, organizerName, nameFor }));
  }

  protected toggleNote(): void {
    this.noteOpen.update((open) => !open);
    if (!this.noteOpen()) return;
    afterNextRender(
      () => {
        this.noteField()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected setAnonymous(anonymous: boolean): void {
    this.ending.update((ending) => ({ ...ending, anonymous }));
  }

  /** The focus goes to "Crear", which shows that the send is under way. */
  protected retry(): void {
    this.createButton()?.nativeElement.focus();
    void submit(this.fields);
  }

  protected clicked(event: Event): void {
    if (event.target instanceof Node && this.infoButton()?.nativeElement.contains(event.target))
      return;
    this.helpOpen.set(false);
  }

  protected emailChanged(): void {
    this.emailRefused.set(false);
    // Said of the email before: the API counts a limit of codes per email.
    this.codeError.set(null);
  }

  protected signedIn(): void {
    const wait = this.code();
    this.code.set(null);
    // Asked again of a session that expired, with the name already typed: the event was on its way.
    if (this.asksName() && (!wait?.sessionExpired || this.nameWrong())) {
      this.codeRight.set(wait);
      this.focusName();
      return;
    }
    this.focusCreate();
    void submit(this.fields);
  }

  protected changeEmail(): void {
    this.code.set(null);
    this.focusEmail();
  }

  protected codeSent(resendAfterSeconds: number): void {
    this.code.update((wait) => wait && { ...wait, resendAt: inSeconds(resendAfterSeconds) });
  }

  protected async signOut(): Promise<void> {
    try {
      await this.session.signOut();
    } catch {
      this.toaster.show(this.transloco.translate('shell.signOutFailed'));
      return;
    }
    this.ending.update((ending) => ({ ...ending, email: '' }));
    this.setName('');
    // A send before was the account signed out's: its token is not sent again.
    this.sent.set(null);
    this.failed.set(false);
    this.codeError.set(null);
    this.toaster.show(this.transloco.translate('shell.signedOut'));
    this.focusEmail();
  }

  private async send(): Promise<undefined> {
    const inCodeStep = this.codeRight() !== null;
    // Enter in the name's field sends too, and the field goes off with the cursor in it.
    this.createNamedButton()?.nativeElement.focus();
    this.sending.emit(true);
    const created = await this.sendWhoever().finally(() => {
      this.sending.emit(false);
    });
    // Last: the page then gives this step's place to "¡Hecho!".
    if (created) this.created.emit(created);
    else {
      this.naming.set(false);
      // Where the fields have taken the code step's place, its button went off with the focus.
      if (inCodeStep && !this.nameRefused()) this.focusCreate();
    }
    return undefined;
  }

  private async sendWhoever(): Promise<CreatedEvent | null> {
    this.failed.set(false);
    // The account on screen as "Crear" was pressed: with one, the form did not check the email.
    const shown = this.account();
    const account = (await this.session.signedIn()) ? this.account() : null;
    if (account) {
      // The form checked the name for the account known as it was pressed, if any: this may be
      // another.
      if (this.nameWrong()) {
        this.refuse();
        return null;
      }
      const sent = await this.sendEvent(account);
      if (sent !== 'signed-out') return sent === 'failed' ? null : sent;
      await this.session.refresh();
      if (this.account()) {
        // Still signed in: the refusal was not the session's, or another account is by now, which
        // may have no name either.
        if (this.nameWrong()) this.refuse();
        else this.failed.set(true);
        return null;
      }
    }
    const expired = account ?? shown;
    // Pressed before it was known who is signed in: the form did not check the email.
    if (!expired && this.noAddress()) {
      if (this.nobodySignedIn()) this.refuse();
      else this.failed.set(true);
      return null;
    }
    if (!expired) {
      await this.sendCode(this.ending().email, false);
      return null;
    }
    this.ending.update((ending) => ({ ...ending, email: expired.email }));
    await this.sendCode(expired.email, true);
    return null;
  }

  private refuse(): void {
    this.nameRefused.set(this.nameWrong());
    this.emailRefused.set(this.emailWrong());
    if (this.nameWrong()) this.focusName();
    else this.focusEmail();
  }

  /** `typed` is already an address: the schema's `parse` throws otherwise. */
  private async sendCode(typed: string, sessionExpired: boolean): Promise<void> {
    if (waiting(this.codeFailure())) return;
    const { email } = signInCodeBodySchema.parse({ email: typed });
    this.codeError.set(null);
    try {
      const sent = await this.api.send(sendSignInCodeEndpoint, { params: {}, body: { email } });
      // Signed in another way while it was asked for: the event needs it no more.
      if (this.account()) return;
      this.code.set({
        email,
        resendAt: inSeconds(sent.resendAfterSeconds),
        sessionExpired,
      });
    } catch (error: unknown) {
      if (!this.account()) this.codeError.set(error);
    }
  }

  private focusCreate(): void {
    afterNextRender(
      () => {
        this.createButton()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private focusName(): void {
    afterNextRender(
      () => {
        this.nameField()?.focus();
      },
      { injector: this.injector },
    );
  }

  private focusEmail(): void {
    afterNextRender(
      () => {
        this.emailField()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private async sendEvent(
    account: SignedInAccount,
  ): Promise<CreatedEvent | 'failed' | 'signed-out'> {
    // The deadline suggested is the one for today as the event is sent, not as the step opened.
    this.firstDay.set(today());
    const deadline = this.deadline();
    const { title, organizerName } = this.details();
    const { note, anonymous } = this.ending();
    const event = {
      title,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      deadline,
      note,
      anonymous,
      options: this.options(),
    };
    const body = JSON.stringify(event);
    const last = this.sent();
    const token = last?.body === body ? last.token : newCapabilityToken();
    this.sent.set({ token, body });
    try {
      if (this.asksName()) {
        this.naming.set(true);
        const named = await this.session.giveName(organizerName, account);
        if (!named) return 'signed-out';
      }
      const answer = await this.api.send(createEventEndpoint, {
        params: {},
        headers: { 'x-management-token': token },
        body: event,
      });
      this.tokens.keep(answer.participationId, token);
      return { participationId: answer.participationId, deadline, title: title.trim() };
    } catch (error) {
      if (apiError(createEventEndpoint, error)?.status === 401) return 'signed-out';
      if (tokenTaken(error)) this.sent.set(null);
      this.failed.set(true);
      return 'failed';
    }
  }
}

function inSeconds(seconds: number): number {
  return Date.now() + seconds * 1000;
}

function tokenTaken(error: unknown): boolean {
  const refused = apiError(createEventEndpoint, error);
  return (
    refused?.status === 400 &&
    refused.body.error.details.some((problem) => problem.code === 'MANAGEMENT_TOKEN_TAKEN')
  );
}
