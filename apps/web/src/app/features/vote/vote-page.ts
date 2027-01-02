import {
  Component,
  DestroyRef,
  Injector,
  type Signal,
  type WritableSignal,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  type MyVote,
  type Option,
  castVoteEndpoint,
  publicEventEndpoint,
} from '@qando/contracts/public-events';
import { ApiClient } from '../../core/api/api-client';
import { apiError, apiResource } from '../../core/api/api-resource';
import { type RequestFailure, requestFailure, waiting } from '../../core/api/request-failure';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { type CodeActions, CodeStep } from '../../shared/ui/code-step';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { Swap } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { NotFoundCard } from '../../shared/ui/not-found-card';
import { GiveWay } from '../../shared/ui/give-way';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { type Answers, allAvailable, resumed } from './answers';
import { type Choice, type KeptCode, forgetCode, keepCode, keptCode } from './kept-code';
import { MyVotes, type StoredVote } from './my-votes';
import { OwnLinkNeeded, type WhyOwnLink } from './own-link-needed';
import { VoteConfirm } from './vote-confirm';
import { VoteDays } from './vote-days';
import { type Ended, type LateNotice, VoteEnded } from './vote-ended';
import { VoteThanks, type WayBack } from './vote-thanks';
import { VoteTimes } from './vote-times';
import { type VoteNotice, VoteWelcome } from './vote-welcome';
import { type CodeSent, type EmailShown, type Voter, VoterEmail } from './voter-email';

type Way = 'quick' | 'confirmed';

interface CodeWait extends Omit<CodeSent, 'kind' | 'token'> {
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

/** `what`: the choice whose email is being confirmed, or the vote itself. */
interface Sending {
  readonly what: Choice | 'vote';
  readonly voter: Voter;
  readonly signOuts: number;
}

/**
 * It may stay as the route goes to another event, and somebody else may sign in or out on it: what
 * a request leaves is kept with its `Voter`, for the next one not to be told what became of
 * another's vote.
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
    OwnLinkNeeded,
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
  readonly eventId = input.required<string>();
  /**
   * An account was signed in here and none is now: an event that asks for the email asks for one,
   * whatever vote this browser holds.
   */
  readonly signedOut = input(false);
  /** The organizer is signed in and has voted, on any device: the closed card says so. */
  readonly organizerVoted = input(false);
  readonly unknownLink = output();

  private readonly myVotes = inject(MyVotes);
  private readonly api = inject(ApiClient);
  private readonly session = inject(Session);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly signingOut = inject(SignOut);
  private readonly pageFocus = inject(PageFocus);

  protected readonly event = apiResource(publicEventEndpoint, () => ({ id: this.eventId() }));
  private readonly stored = resource({
    params: () => this.eventId(),
    loader: ({ params }) => this.myVotes.stored(params),
  });
  /** Null too while it is read again. */
  private readonly holder = computed<StoredVote | null>(() =>
    this.stored.hasValue() && !this.stored.isLoading() ? this.stored.value() : null,
  );
  private readonly hasVoterList = computed<boolean>(
    () => this.event.hasValue() && this.event.value().hasVoterList === true,
  );
  /** With a list of who votes, nobody does before it is known who they are on it. */
  private readonly holderUnread = computed<unknown>(() => {
    const holder = this.holder();
    return holder?.kind === 'unread' && this.hasVoterList() ? holder.error : this.stored.error();
  });
  protected readonly unreadable = computed<unknown>(() => {
    if (!this.event.hasValue()) return this.event.error();
    return this.event.value().state === 'open' ? this.holderUnread() : undefined;
  });
  protected readonly asksEmail = computed<boolean>(
    () => this.event.hasValue() && this.event.value().voterIdentity === 'verified',
  );
  /** Not while either is read again: the answer would undo what is marked by then. */
  protected readonly ready = computed<boolean>(
    () =>
      this.event.hasValue() &&
      !this.event.isLoading() &&
      this.holder() !== null &&
      this.holderUnread() === undefined &&
      this.voterEmail.ready(),
  );
  private readonly storedVote = computed(() => {
    const holder = this.holder();
    return holder?.kind === 'voted' ? holder.vote : null;
  });
  private readonly linkUnknown = computed(() => this.holder()?.kind === 'unknownLink');
  /** The name on the event's list of whoever votes here; null where the voter gives theirs. */
  protected readonly listedAs = computed<string | null>(() => {
    const holder = this.holder();
    if (holder?.kind === 'listed') return holder.name;
    const vote = this.hasVoterList() ? this.storedVote() : null;
    return (vote?.byOrganizer ? null : vote?.name) ?? null;
  });
  /** Read once for each voter: it is forgotten while the page still goes on from it. */
  private readonly kept = computed<KeptCode | null>(() => {
    const { eventId, account } = this.voterEmail.voter();
    return account === null ? keptCode(eventId) : null;
  });
  protected readonly voterEmail: VoterEmail = new VoterEmail(
    this.eventId,
    this.storedVote,
    computed(() => this.kept()?.email ?? (this.asksEmail() && this.signedOut() ? '' : null)),
    this.asksEmail,
  );
  private readonly refusedFor = linkedSignal<Voter, 'optionsChanged' | 'emailLost' | null>({
    source: this.voterEmail.voter,
    computation: () => null,
  });
  protected readonly optionsReplaced = computed<boolean>(
    () => this.refusedFor() === 'optionsChanged',
  );
  protected readonly notice = computed<VoteNotice | null>(() => {
    const refusedFor = this.refusedFor();
    if (refusedFor !== null) return refusedFor;
    if (this.voterEmail.vote() !== null) {
      const shown = this.voterEmail.shown();
      if (shown.kind === 'kept') return 'alreadyVoted';
      return shown.kind === 'account' && !shown.found ? 'accountVoted' : 'emailVoted';
    }
    return this.linkUnknown() ? 'unknownLink' : null;
  });
  private readonly refusal = signal<{ voter: Voter; refusal: Refusal } | null>(null);
  /** What the event has become is for everybody; the notice, only for whose vote it is of. */
  private readonly refused = computed<Refusal | null>(() => {
    const refused = this.refusal();
    if (refused?.voter.eventId !== this.eventId()) return null;
    const { voter, refusal } = refused;
    if (voter === this.voterEmail.voter() || !('notice' in refusal)) return refusal;
    return { ...refusal, notice: null };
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
    if (refused?.kind === 'closed' && refused.notice !== null)
      return { kind: 'closed', title, organizerName, notice: refused.notice };
    // The closed card says that the vote was registered: it waits for its read, but shows without
    // it when that fails. `error()` would go on telling of the last read during the next.
    const asked = this.stored.hasValue() || this.stored.status() === 'error';
    if (!asked || !this.voterEmail.ready()) return null;
    const voted = this.organizerVoted() || this.voterEmail.vote() !== null;
    const notice = voted ? 'voted' : null;
    return { kind: 'closed', title, organizerName, notice };
  });
  protected readonly step: WritableSignal<number> = linkedSignal({
    source: this.voterEmail.voter,
    computation: () => 1,
  });
  /**
   * Null: step 1 asks no code. It stays while step 1 leaves the screen, and is over on coming back
   * to it and as somebody else votes. A page loaded again starts from the one its tab kept.
   */
  protected readonly code: WritableSignal<CodeWait | null> = linkedSignal<
    { voter: Voter; step: number },
    CodeWait | null
  >({
    source: () => ({ voter: this.voterEmail.voter(), step: this.step() }),
    computation: ({ voter, step }, previous) => {
      if (previous?.source.voter.eventId === voter.eventId) {
        return step === 1 ? null : previous.value;
      }
      const kept = this.kept();
      return kept && this.waitFor(voter, kept);
    },
  });
  /**
   * The name that the page puts in the field, another object each time it puts one. A choice goes
   * on with the one shown, though its vote is found with another since.
   */
  private readonly offered: Signal<{ readonly name: string }> = linkedSignal<
    {
      voter: Voter;
      shown: EmailShown;
      chosen: boolean;
      vote: string | undefined;
      account: string;
    },
    { readonly name: string }
  >({
    source: () => ({
      voter: this.voterEmail.voter(),
      shown: this.voterEmail.shown(),
      chosen: this.sending() !== null || this.code() !== null || this.step() !== 1,
      vote: this.voterEmail.vote()?.name,
      account: this.accountName(),
    }),
    computation: ({ voter, shown, chosen, vote, account }, previous) => {
      if (previous?.source.voter.eventId !== voter.eventId) {
        return { name: vote ?? this.kept()?.name ?? account };
      }
      const before = previous.source;
      const same = vote === before.vote && (vote !== undefined || account === before.account);
      const seen = vote === before.vote || (shown.kind === 'account' && !shown.found);
      const stays =
        voter === before.voter ? same || (chosen && seen) : isEmailOf(before.voter, shown);
      return stays ? previous.value : { name: vote ?? account };
    },
  });
  /** One typed stays as the account signs out: it may be of whoever asked for it. */
  protected readonly name: WritableSignal<string> = linkedSignal<
    { voter: Voter; vote: string | undefined; offered: { readonly name: string } },
    string
  >({
    source: () => ({
      voter: this.voterEmail.voter(),
      vote: this.voterEmail.vote()?.name,
      offered: this.offered(),
    }),
    computation: ({ voter, vote, offered }, previous) => {
      if (previous?.source.voter.eventId !== voter.eventId) return offered.name;
      const before = previous.source;
      if (offered === before.offered) return previous.value;
      const typed = previous.value !== before.offered.name;
      const stays =
        typed && (voter === before.voter ? vote === before.vote : voter.account === null);
      return stays ? previous.value : offered.name;
    },
  });
  /**
   * Who has sent a vote, also one that failed, as only its answer may be lost. The limit of
   * requests refuses before anything is stored, and options are replaced only while there is no
   * vote.
   */
  private readonly senders = new WeakSet<Voter>();
  /**
   * Those marked stay as the account signs out, as they may be of whoever asked for it; not those
   * of a vote it has or that `senders` tells of, which nobody else is to see.
   */
  protected readonly answers: WritableSignal<Answers> = linkedSignal<
    { voter: Voter; ids: string[]; vote: MyVote | null },
    Answers
  >({
    source: () => ({
      voter: this.voterEmail.voter(),
      ids: this.event.hasValue() ? this.event.value().options.map(({ id }) => id) : [],
      vote: this.voterEmail.vote(),
    }),
    computation: ({ voter, ids, vote }, previous) => {
      if (vote || !previous) return resumed(ids, vote?.votes ?? {});
      const before = previous.source;
      const signedOut =
        voter !== before.voter && voter.eventId === before.voter.eventId && voter.account === null;
      const unsent = before.vote === null && !this.senders.has(before.voter);
      return resumed(ids, signedOut && unsent ? previous.value : {});
    },
  });
  /** Leaving the step by its tab closes the confirmation. */
  protected readonly confirming = linkedSignal({ source: this.step, computation: () => false });
  private readonly nowSending = signal<Sending | null>(null);
  /**
   * An email being confirmed holds nobody back once whoever gave it has signed out. Not when their
   * session was only found ended: the choice then goes on.
   */
  private readonly sending = computed<Sending['what'] | null>(() => {
    const now = this.nowSending();
    if (now === null) return null;
    const left = now.voter !== this.voterEmail.voter() && now.signOuts !== this.session.signOuts();
    return left && now.what !== 'vote' ? null : now.what;
  });
  protected readonly locked = computed<boolean>(
    () => this.sending() !== null || this.signingOut.onItsWay(),
  );
  private readonly failed = signal<{
    readonly voter: Voter;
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
  private readonly sent = signal<{ voter: Voter; link: string; updated: boolean } | null>(null);
  protected readonly thanks = computed<{ wayBack: WayBack; updated: boolean } | null>(() => {
    const sent = this.sent();
    if (sent?.voter !== this.voterEmail.voter()) return null;
    const { link, updated } = sent;
    if (this.listedAs() !== null) return { wayBack: { kind: 'ownLink' }, updated };
    return {
      wayBack: this.asksEmail() ? { kind: 'email' } : { kind: 'privateLink', link },
      updated,
    };
  });
  private readonly notOnTheList = signal<Voter | null>(null);
  protected readonly ownLinkNeeded = computed<WhyOwnLink | null>(() => {
    if (this.notOnTheList() === this.voterEmail.voter()) {
      return this.listedAs() === null ? 'refused' : 'takenOff';
    }
    if (!this.hasVoterList()) return null;
    if (this.linkUnknown()) return 'unknownLink';
    return this.holder()?.kind === 'none' ? 'groupLink' : null;
  });
  private readonly stepsGone = computed<boolean>(
    () => this.notFound() || !!(this.ended() ?? this.thanks() ?? this.ownLinkNeeded()),
  );

  protected readonly hasTimes = computed(
    () => this.event.hasValue() && this.event.value().options.some(({ time }) => time !== null),
  );

  private readonly steps = viewChild(StepStack);
  private readonly welcome = viewChild(VoteWelcome);

  constructor() {
    effect(() => {
      if (this.linkUnknown()) this.unknownLink.emit();
    });
    this.signingOut.stayOn({
      // A vote on its way may be stored: there is nothing left to go on with.
      halfDone: () => {
        const sending = this.sending();
        const voting = sending === 'quick' || sending === 'vote';
        return !voting && !this.stepsGone();
      },
      signedOut: () => {
        this.focusSignedOut();
      },
    });
  }

  /**
   * A rate limit is told wherever a vote can be sent, in any event: the API counts every request
   * from the address.
   */
  private failureFor(way: Way): RequestFailure | null {
    const [failure, failed] = [this.failure(), this.failed()];
    const here = failed?.way === way && failed.voter === this.voterEmail.voter();
    return here || waiting(failure) ? failure : null;
  }

  /** The event too: the vote's error may say that it was cancelled, but `ended` ignores it. */
  protected readAgain(): void {
    this.event.reload();
    if (this.stored.error() || this.holder()?.kind === 'unread') this.stored.reload();
  }

  protected async choose(choice: Choice): Promise<void> {
    const eventId = this.eventId();
    const pressed = document.activeElement;
    if (this.asksEmail()) await this.giveEmail(eventId, choice);
    else await this.goOn(choice);
    // The next voter's choice, with the focus of its own, may be on its way by now.
    if (this.nowSending() === null) this.focusAgain(pressed, eventId);
  }

  private startSending(what: Sending['what']): Sending {
    const sending = {
      what,
      voter: this.voterEmail.voter(),
      signOuts: this.session.signOuts(),
    };
    this.nowSending.set(sending);
    return sending;
  }

  private endSending(sending: Sending): void {
    this.nowSending.update((now) => (now === sending ? null : now));
  }

  /**
   * The browser takes the focus off a button that is off, but only as it draws it: a quick answer
   * finds it still there.
   */
  private focusAgain(pressed: Element | null, eventId: string): void {
    this.onceRendered(() => {
      const focused = document.activeElement;
      if (!this.staysInStep1(eventId)) return;
      if (focused !== document.body && focused !== pressed) return;
      if (pressed instanceof HTMLButtonElement && !pressed.disabled) pressed.focus();
      else this.steps()?.focusCard();
    });
  }

  private async giveEmail(eventId: string, choice: Choice): Promise<void> {
    const voter = this.voterEmail.voter();
    // Read before the session may be found ended, which leaves the account's vote behind.
    const late = this.voterEmail.vote() ? 'lateEdit' : 'lateVote';
    const sending = this.startSending(choice);
    this.refusedFor.set(null);
    this.failed.set(null);
    try {
      const given = await this.voterEmail.give();
      if (given?.kind === 'codeSent') this.askCode(eventId, given, choice, late);
      else if (given?.kind === 'ready') await this.goOn(choice);
    } catch (error) {
      // Any other failure is the email's, which step 1 tells.
      const still = isEmailOf(voter, this.voterEmail.shown());
      await this.refuse(still ? this.voterEmail.voter() : voter, error, late);
    } finally {
      this.endSending(sending);
    }
  }

  private staysInStep1(eventId: string): boolean {
    return eventId === this.eventId() && this.step() === 1 && !this.code() && !this.stepsGone();
  }

  private accountName(): string {
    return this.voterEmail.voter().account === null ? '' : this.session.settledName();
  }

  protected async signOut(): Promise<void> {
    const [pressed, eventId] = [document.activeElement, this.eventId()];
    this.pageFocus.asked();
    if (await this.signingOut.ask()) this.focusSignedOut();
    else this.focusAgain(pressed, eventId);
  }

  private focusSignedOut(): void {
    this.onceRendered(() => {
      if (this.asksEmail()) this.welcome()?.focusFirstEmpty();
      else if (document.activeElement === document.body) this.steps()?.focusCard();
    });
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

  private askCode(
    eventId: string,
    { email, token, resendAfterSeconds }: CodeSent,
    choice: Choice,
    late: LateNotice,
  ): void {
    const resendAt = Date.now() + resendAfterSeconds * 1000;
    const kept = { name: this.name(), email, token, choice, resendAt };
    keepCode(eventId, kept);
    this.code.set(this.waitFor(this.voterEmail.voter(), kept, late));
  }

  private waitFor(voter: Voter, kept: KeptCode, late: LateNotice = 'lateVote'): CodeWait {
    const { eventId } = voter;
    const orCard = <T>(request: Promise<T>): Promise<T> =>
      request.catch(async (error: unknown) => {
        if (await this.refuse(voter, error, late)) forgetCode(eventId);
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
    const confirmed = await this.voterEmail.confirm(kept, code);
    forgetCode(eventId);
    if (confirmed === null) return;
    if (confirmed === 'ready') await this.goOn(kept.choice);
    if (eventId !== this.eventId() || this.step() !== 1) return;
    if (this.stepsGone()) return;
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
    const voter = this.voterEmail.voter();
    const mayBeStored = this.senders.has(voter);
    const sending = this.startSending('vote');
    this.senders.add(voter);
    this.failed.set(null);
    this.refusedFor.set(null);
    try {
      const { link, updated } = await this.voterEmail.cast({
        // With a list the API takes the name on it, but the list may have gone since it was read.
        ...(named && { name: this.listedAs() ?? this.name().trim() }),
        votes,
      });
      this.sent.set({ voter, link, updated });
    } catch (error) {
      const code = refusalCode(error);
      if (code === 'RATE_LIMITED' && !mayBeStored) this.senders.delete(voter);
      if (code === 'OPTIONS_CHANGED') await this.showNewOptions(voter, way);
      else if (code === 'EMAIL_NOT_CONFIRMED') this.askEmailAgain(voter);
      else if (code === 'ALREADY_VOTED') await this.showVoteFound(voter, error);
      else if (code === 'NOT_ON_THE_LIST') this.notOnTheList.set(voter);
      else if (!(await this.refuse(voter, error, this.voterEmail.vote() ? 'lateEdit' : null))) {
        this.failed.set({ voter, way, error });
      }
    } finally {
      this.endSending(sending);
    }
  }

  /**
   * Shows the card of what the event has become when that is what `error` says. False otherwise:
   * the caller tells the error. `late` is what the card of a closed event says of the vote; null
   * when it may be stored or not.
   */
  private async refuse(voter: Voter, error: unknown, late: LateNotice | null): Promise<boolean> {
    const refused = refusalOf(error, late);
    // Read again first, for the closed card not to turn into the confirmed one once seen.
    const refusal =
      refused?.kind === 'closed' ? await this.whyClosed(voter.eventId, refused) : refused;
    if (refusal === null) return false;
    this.refusal.set({ voter, refusal });
    if ('notice' in refusal && refusal.notice === null && voter === this.voterEmail.voter()) {
      void this.readKeptVote(voter, refusal);
    }
    return true;
  }

  /** The vote and its email were deleted on request while the page was open. */
  private askEmailAgain(voter: Voter): void {
    if (voter !== this.voterEmail.voter()) return;
    const [name, answers, shown] = [this.name(), this.answers(), this.voterEmail.shown()];
    this.voterEmail.ask('email' in shown ? shown.email : '');
    // They started from the vote that has gone.
    this.name.set(name);
    this.answers.set(answers);
    this.refusedFor.set('emailLost');
    this.step.set(1);
  }

  private async showVoteFound(voter: Voter, error: unknown): Promise<void> {
    if (voter !== this.voterEmail.voter()) return;
    const found = await this.voterEmail.findVote();
    if (voter !== this.voterEmail.voter()) return;
    if (!found) this.failed.set({ voter, way: 'quick', error });
    this.step.set(1);
  }

  private onceRendered(act: () => void): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(act, { injector: this.injector });
  }

  /** Sets no answers: they follow the event (`answers`), and each of its options is new. */
  private async showNewOptions(voter: Voter, way: Way): Promise<void> {
    try {
      const event = await this.api.send(publicEventEndpoint, { params: { id: voter.eventId } });
      if (voter !== this.voterEmail.voter()) return;
      this.event.set(event);
      this.senders.delete(voter);
      this.refusedFor.set('optionsChanged');
      this.confirming.set(false);
      this.step.set(way === 'quick' ? 1 : 2);
    } catch (error) {
      this.failed.set({ voter, way, error });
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
    voter: Voter,
    refusal: Extract<Refusal, { notice: unknown }>,
  ): Promise<void> {
    const { kind } = await this.voterEmail.read();
    if (kind === 'unread' || this.refusal()?.refusal !== refusal) return;
    const notice = kind === 'voted' ? 'lateEdit' : 'lateVote';
    this.refusal.set({ voter, refusal: { ...refusal, notice } });
  }
}

/**
 * The voter is still the same person once their session was found ended by a choice, which goes on
 * with a code to the account's email.
 */
function isEmailOf({ account }: Voter, shown: EmailShown): boolean {
  return 'email' in shown && shown.email === account;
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
