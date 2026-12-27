import {
  Component,
  DestroyRef,
  Injector,
  type WritableSignal,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import { type Option, castVoteEndpoint, publicEventEndpoint } from '@qando/contracts';
import { isValidVoterName } from '@qando/domain';
import { ApiClient } from '../../core/api/api-client';
import { apiError, apiResource } from '../../core/api/api-resource';
import { type RequestFailure, requestFailure, waiting } from '../../core/api/request-failure';
import { Session } from '../../core/auth/session';
import { markedSignedIn } from '../../core/auth/signed-in-mark';
import { type CodeActions, CodeStep } from '../../shared/ui/code-step';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { Swap } from '../../shared/ui/motion';
import { NotFoundCard } from '../../shared/ui/not-found-card';
import { GiveWay } from '../../shared/ui/give-way';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { type Answers, allAvailable, resumed } from './answers';
import { type Choice, type KeptCode, forgetCode, keepCode, keptCode } from './kept-code';
import { MyVotes } from './my-votes';
import { VoteConfirm } from './vote-confirm';
import { VoteDays } from './vote-days';
import { type Ended, type LateNotice, VoteEnded } from './vote-ended';
import { VoteThanks } from './vote-thanks';
import { VoteTimes } from './vote-times';
import { type VoteNotice, VoteWelcome } from './vote-welcome';
import { type CodeSent, type Confirmed, VoterEmail } from './voter-email';

type Way = 'quick' | 'confirmed';

interface CodeWait extends Omit<CodeSent, 'kind'> {
  readonly actions: CodeActions;
}

interface ClosedRefusal {
  readonly kind: 'closed';
  readonly notice: LateNotice | null;
}

type Refusal =
  | ClosedRefusal
  | {
      readonly kind: 'confirmed';
      readonly option: Option;
      readonly timeZone: string;
      readonly notice: LateNotice | null;
    }
  | { readonly kind: 'cancelled'; readonly title: string }
  | { readonly kind: 'notFound' };

/**
 * The router keeps the page when the route goes to another event, so what a send leaves is kept
 * with its event's participation ID.
 */
@Component({
  selector: 'app-vote-page',
  imports: [
    CodeStep,
    ErrorState,
    GiveWay,
    NgTemplateOutlet,
    LoadingState,
    NotFoundCard,
    Step,
    StepStack,
    Swap,
    TranslocoPipe,
    VoteConfirm,
    VoteDays,
    VoteEnded,
    VoteThanks,
    VoteTimes,
    VoteWelcome,
  ],
  styleUrl: './vote-page.scss',
  templateUrl: './vote-page.html',
})
export class VotePage {
  /** The route's parameter of this name. */
  readonly eventId = input.required<string>();

  private readonly myVotes = inject(MyVotes);
  private readonly api = inject(ApiClient);
  private readonly session = inject(Session);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly event = apiResource(publicEventEndpoint, () => ({ id: this.eventId() }));
  /** Never fails: `MyVotes` answers `unread` when the API cannot. */
  private readonly stored = resource({
    params: () => this.eventId(),
    loader: ({ params }) => this.myVotes.stored(params),
  });
  protected readonly asksEmail = computed<boolean>(
    () => this.event.hasValue() && this.event.value().voterIdentity === 'verified',
  );
  private readonly waitsForAccount = computed<boolean>(
    () => this.asksEmail() && this.session.account() === undefined && markedSignedIn(),
  );
  protected readonly ready = computed(
    () => this.event.hasValue() && this.stored.hasValue() && !this.waitsForAccount(),
  );
  private readonly storedVote = computed(() => {
    const stored = this.stored.hasValue() ? this.stored.value() : null;
    return stored?.kind === 'voted' ? stored.vote : null;
  });
  /** Read once for each event: it is forgotten while the page still goes on from it. */
  private readonly kept = computed<KeptCode | null>(() => keptCode(this.eventId()));
  protected readonly voterEmail = new VoterEmail(
    this.eventId,
    this.storedVote,
    computed(() => this.kept()?.email ?? null),
  );
  private readonly refusedFor = linkedSignal<string, 'optionsChanged' | 'emailLost' | null>({
    source: this.eventId,
    computation: () => null,
  });
  protected readonly optionsReplaced = computed<boolean>(
    () => this.refusedFor() === 'optionsChanged',
  );
  protected readonly notice = computed<VoteNotice | null>(() => {
    const refusedFor = this.refusedFor();
    if (refusedFor !== null) return refusedFor;
    if (this.voterEmail.vote() !== null) {
      return this.voterEmail.shown().kind === 'kept' ? 'alreadyVoted' : 'emailVoted';
    }
    return this.stored.hasValue() && this.stored.value().kind === 'unknownLink'
      ? 'unknownLink'
      : null;
  });
  private readonly refusal = signal<{ eventId: string; refusal: Refusal } | null>(null);
  private readonly refused = computed<Refusal | null>(() => {
    const refused = this.refusal();
    return refused?.eventId === this.eventId() ? refused.refusal : null;
  });
  protected readonly notFound = computed(() => {
    if (this.refused()?.kind === 'notFound') return true;
    const status = apiError(publicEventEndpoint, this.event.error())?.status;
    return status === 404 || status === 400;
  });
  protected readonly ended = computed<Ended | null>(() => {
    const refused = this.refused();
    if (refused?.kind === 'cancelled') return { kind: 'cancelled', title: refused.title };
    const error = apiError(publicEventEndpoint, this.event.error());
    if (error?.status === 410) return { kind: 'cancelled', title: error.body.error.title };
    if (!this.event.hasValue()) return null;
    const { title, organizerName, state, confirmedOption, timeZone } = this.event.value();
    if (refused?.kind === 'confirmed') return { ...refused, title, organizerName };
    // The API names the confirmed option exactly when the event is confirmed.
    if (confirmedOption !== null) {
      return {
        kind: 'confirmed',
        title,
        organizerName,
        option: confirmedOption,
        timeZone,
        notice: null,
      };
    }
    if (state === 'open' && refused === null) return null;
    if (refused?.kind === 'closed')
      return { kind: 'closed', title, organizerName, notice: refused.notice };
    // The closed card waits for this browser's vote: it says whether it was registered.
    if (!this.stored.hasValue()) return null;
    const notice = this.voterEmail.vote() === null ? null : 'voted';
    return { kind: 'closed', title, organizerName, notice };
  });
  protected readonly step: WritableSignal<number> = linkedSignal({
    source: this.eventId,
    computation: () => 1,
  });
  /**
   * Null: step 1 asks no code. It stays while step 1 leaves the screen, and is over on coming back
   * to it. A page loaded again starts from the one its tab kept.
   */
  protected readonly code: WritableSignal<CodeWait | null> = linkedSignal<
    { eventId: string; step: number },
    CodeWait | null
  >({
    source: () => ({ eventId: this.eventId(), step: this.step() }),
    computation: ({ eventId, step }, previous) => {
      if (previous?.source.eventId === eventId) return step === 1 ? null : previous.value;
      const kept = this.kept();
      return kept && this.waitFor(eventId, kept);
    },
  });
  /**
   * Without a vote, it goes with the account's in step 1, unless the voter changed it; past step 1,
   * a sign-out in another tab must not empty it.
   */
  protected readonly name: WritableSignal<string> = linkedSignal<
    { eventId: string; step: number; vote: string | undefined; account: string },
    string
  >({
    source: () => ({
      eventId: this.eventId(),
      step: this.step(),
      vote: this.voterEmail.vote()?.name,
      account: this.asksEmail() ? this.session.settledName() : '',
    }),
    computation: ({ eventId, step, vote, account }, previous) => {
      if (previous?.source.eventId !== eventId) return this.kept()?.name ?? vote ?? account;
      const typed = previous.value !== (previous.source.vote ?? previous.source.account);
      const stays = previous.source.vote === vote && (typed || step !== 1);
      return stays ? previous.value : (vote ?? account);
    },
  });
  protected readonly answers = linkedSignal<Answers>(() => {
    const ids = this.event.hasValue() ? this.event.value().options.map(({ id }) => id) : [];
    return resumed(ids, this.voterEmail.vote()?.votes ?? {});
  });
  /** Leaving the step by its tab closes the confirmation. */
  protected readonly confirming = linkedSignal({ source: this.step, computation: () => false });
  protected readonly sending = signal(false);
  private readonly failed = signal<{
    readonly eventId: string;
    readonly way: Way;
    readonly error: unknown;
  } | null>(null);
  private readonly failure = requestFailure(() => this.failed()?.error);
  protected readonly quickVoteFailure = computed<RequestFailure | null>(() =>
    this.failureFor('quick'),
  );
  protected readonly confirmedFailure = computed<RequestFailure | null>(() =>
    this.failureFor('confirmed'),
  );
  private readonly sent = signal<{ eventId: string; link: string; updated: boolean } | null>(null);
  protected readonly thanks = computed<{ link: string; updated: boolean } | null>(() => {
    const sent = this.sent();
    return sent?.eventId === this.eventId() ? sent : null;
  });

  protected readonly hasTimes = computed(
    () => this.event.hasValue() && this.event.value().options.some(({ time }) => time !== null),
  );

  private readonly steps = viewChild(StepStack);
  private readonly welcome = viewChild(VoteWelcome);

  /**
   * A rate limit is told wherever a vote can be sent, in any event: the API counts every request
   * from the address.
   */
  private failureFor(way: Way): RequestFailure | null {
    const [failure, failed] = [this.failure(), this.failed()];
    const here = failed?.way === way && failed.eventId === this.eventId();
    return here || waiting(failure) ? failure : null;
  }

  constructor() {
    // What the name goes with is told from its first read, which a page loaded again on its code
    // step would leave for after the code: too late to see the vote found or the account gone.
    effect(() => {
      if (this.ready()) this.name();
    });
  }

  protected async choose(choice: Choice): Promise<void> {
    const eventId = this.eventId();
    const pressed = document.activeElement;
    if (this.asksEmail()) await this.giveEmail(eventId, choice);
    else await this.goOn(choice);
    // The browser takes the focus off a button that is off, but only as it draws it: a quick answer
    // finds it still there.
    this.onceRendered(() => {
      const focused = document.activeElement;
      if (!this.staysInStep1(eventId)) return;
      if (focused !== document.body && focused !== pressed) return;
      if (pressed instanceof HTMLButtonElement && !pressed.disabled) pressed.focus();
      else this.steps()?.focusCard();
    });
  }

  private async giveEmail(eventId: string, choice: Choice): Promise<void> {
    this.sending.set(true);
    this.refusedFor.set(null);
    this.failed.set(null);
    try {
      const given = await this.voterEmail.give();
      if (given?.kind === 'codeSent') this.askCode(eventId, given, choice);
      else if (given) await this.confirmed(given.kind, choice);
    } catch (error) {
      // Any other failure is the email's, which step 1 tells.
      await this.refuse(eventId, error, 'lateVote');
    } finally {
      this.sending.set(false);
    }
  }

  private staysInStep1(eventId: string): boolean {
    const gone = this.thanks() ?? this.ended() ?? this.code();
    return eventId === this.eventId() && this.step() === 1 && !gone && !this.notFound();
  }

  protected correctEmail(email: string): void {
    forgetCode(this.eventId());
    this.voterEmail.ask(email);
    this.code.set(null);
    this.onceRendered(() => this.welcome()?.focusEmail());
  }

  protected sendAnswers(): void {
    void this.send(this.answers(), 'confirmed');
  }

  private askCode(eventId: string, { email, resendAfterSeconds }: CodeSent, choice: Choice): void {
    const resendAt = Date.now() + resendAfterSeconds * 1000;
    const kept = { name: this.name(), email, choice, resendAt };
    keepCode(eventId, kept);
    this.code.set(this.waitFor(eventId, kept));
  }

  private waitFor(eventId: string, kept: KeptCode): CodeWait {
    const orCard = <T>(request: Promise<T>): Promise<T> =>
      request.catch(async (error: unknown) => {
        if (await this.refuse(eventId, error, 'lateVote')) forgetCode(eventId);
        throw error;
      });
    return {
      email: kept.email,
      resendAfterSeconds: Math.max(0, Math.ceil((kept.resendAt - Date.now()) / 1000)),
      actions: {
        use: (code) => orCard(this.useCode(eventId, code, kept)),
        send: () => orCard(this.sendAnother(eventId, kept)),
      },
    };
  }

  private async useCode(eventId: string, code: string, kept: KeptCode): Promise<void> {
    const confirmed = await this.voterEmail.confirm(kept.email, code);
    forgetCode(eventId);
    if (eventId !== this.eventId()) return;
    await this.confirmed(confirmed, kept.choice);
    if (eventId !== this.eventId() || this.step() !== 1) return;
    if (this.thanks() || this.ended() || this.notFound()) return;
    this.code.set(null);
    this.onceRendered(() => this.steps()?.focusCard());
  }

  private async sendAnother(eventId: string, kept: KeptCode): Promise<number> {
    const seconds = await this.voterEmail.sendCode(kept.email);
    // Not when the email was to be corrected meanwhile.
    if (keptCode(eventId)?.email === kept.email) {
      keepCode(eventId, { ...kept, resendAt: Date.now() + seconds * 1000 });
    }
    return seconds;
  }

  /** Stays in step 1 with a vote the voter has not seen, or a name that went with its account. */
  private async confirmed(confirmed: Confirmed, choice: Choice): Promise<void> {
    if (confirmed === 'ready' && isValidVoterName(this.name())) await this.goOn(choice);
  }

  private async goOn(choice: Choice): Promise<void> {
    if (choice === 'days') {
      this.step.set(2);
      return;
    }
    const optionIds = this.event.hasValue() ? this.event.value().options.map(({ id }) => id) : [];
    await this.send(allAvailable(optionIds), 'quick');
  }

  private async send(votes: Answers, way: Way): Promise<void> {
    if (!this.event.hasValue()) return;
    const named = this.event.value().voterIdentity !== 'anonymous';
    const eventId = this.eventId();
    // Read before sending: a refused edit then still knows the page showed a stored vote.
    const showedVote = this.voterEmail.vote() !== null;
    this.sending.set(true);
    this.failed.set(null);
    this.refusedFor.set(null);
    try {
      const { link, updated } = await this.myVotes.cast(eventId, {
        ...(named && { name: this.name().trim() }),
        votes,
      });
      this.sent.set({ eventId, link, updated });
    } catch (error) {
      const code = refusalCode(error);
      if (code === 'OPTIONS_CHANGED') await this.showNewOptions(eventId, way);
      else if (code === 'EMAIL_NOT_CONFIRMED') this.askEmailAgain(eventId);
      else if (code === 'ALREADY_VOTED') await this.showVoteFound(eventId, error);
      else if (!(await this.refuse(eventId, error, showedVote ? 'lateEdit' : null))) {
        this.failed.set({ eventId, way, error });
      }
    } finally {
      this.sending.set(false);
    }
  }

  /**
   * Shows the card of what the event has become when that is what `error` says. False otherwise:
   * the caller tells the error. `late` is what the card of a closed event says of the vote; null
   * when it may be stored or not.
   */
  private async refuse(eventId: string, error: unknown, late: LateNotice | null): Promise<boolean> {
    const refused = refusalOf(error, late);
    // A closed event is read again before its card shows, for the card not to change once seen.
    const refusal = refused?.kind === 'closed' ? await this.whyClosed(eventId, refused) : refused;
    if (refusal === null) return false;
    this.refusal.set({ eventId, refusal });
    if ('notice' in refusal && refusal.notice === null) {
      void this.readKeptVote(eventId, refusal);
    }
    return true;
  }

  /** The vote and its email were deleted on request while the page was open. */
  private askEmailAgain(eventId: string): void {
    if (eventId !== this.eventId()) return;
    const [name, answers, shown] = [this.name(), this.answers(), this.voterEmail.shown()];
    this.voterEmail.ask(shown.kind === 'read' ? shown.email : '');
    // They started from the vote that has gone.
    this.name.set(name);
    this.answers.set(answers);
    this.refusedFor.set('emailLost');
    this.step.set(1);
  }

  private async showVoteFound(eventId: string, error: unknown): Promise<void> {
    if (eventId !== this.eventId()) return;
    const found = await this.voterEmail.findVote();
    if (eventId !== this.eventId()) return;
    if (!found) this.failed.set({ eventId, way: 'quick', error });
    this.step.set(1);
  }

  private onceRendered(act: () => void): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(act, { injector: this.injector });
  }

  /** Sets no answers: they follow the event (`answers`), and each of its options is new. */
  private async showNewOptions(eventId: string, way: Way): Promise<void> {
    try {
      const event = await this.api.send(publicEventEndpoint, { params: { id: eventId } });
      if (eventId !== this.eventId()) return;
      this.event.set(event);
      this.refusedFor.set('optionsChanged');
      this.confirming.set(false);
      this.step.set(way === 'quick' ? 1 : 2);
    } catch (error) {
      this.failed.set({ eventId, way, error });
    }
  }

  private async whyClosed(eventId: string, closed: ClosedRefusal): Promise<Refusal> {
    try {
      const { confirmedOption, timeZone } = await this.api.send(publicEventEndpoint, {
        params: { id: eventId },
      });
      return confirmedOption === null
        ? closed
        : { kind: 'confirmed', option: confirmedOption, timeZone, notice: closed.notice };
    } catch {
      return closed;
    }
  }

  /**
   * A new vote refused as voting closed may still be stored, by an earlier send whose answer was
   * lost: the card says which once it is read, and nothing when it cannot be, as there may be a
   * vote or not.
   */
  private async readKeptVote(
    eventId: string,
    refusal: Extract<Refusal, { notice: unknown }>,
  ): Promise<void> {
    const { kind } = await this.myVotes.stored(eventId);
    if (kind === 'unread' || this.refusal()?.refusal !== refusal) return;
    const notice = kind === 'voted' ? 'lateEdit' : 'lateVote';
    this.refusal.set({ eventId, refusal: { ...refusal, notice } });
  }
}

function refusalCode(error: unknown): string | undefined {
  // The edit endpoint answers the same bodies as the cast, save a 403 that `MyVotes` handles.
  return apiError(castVoteEndpoint, error)?.body.error.code;
}

function refusalOf(error: unknown, late: LateNotice | null): Refusal | null {
  // The edit and the voter's email endpoints answer these statuses with the cast's bodies.
  const refused = apiError(castVoteEndpoint, error);
  switch (refused?.status) {
    case 409:
      return { kind: 'closed', notice: late };
    case 410:
      return { kind: 'cancelled', title: refused.body.error.title };
    case 404:
      return { kind: 'notFound' };
    default:
      return null;
  }
}
