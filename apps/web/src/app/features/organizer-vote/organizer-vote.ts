import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  type WritableSignal,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  resource,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import type { ManagedEvent } from '@qando/contracts';
import { sameVoterName } from '@qando/domain';
import { requestFailure } from '../../core/api/request-failure';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { ErrorState } from '../../shared/ui/error-state';
import { GiveWay } from '../../shared/ui/give-way';
import { LoadingState } from '../../shared/ui/loading-state';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { EventManagement } from '../manage/event-management';
import { type Answers, resumed, sameAnswers } from '../vote/answers';
import { type HeldVote, MyVotes } from '../vote/my-votes';
import { VoteConfirm } from '../vote/vote-confirm';
import { VoteDays } from '../vote/vote-days';
import { VoteTimes } from '../vote/vote-times';
import { OrganizerThanks } from './organizer-thanks';

/** The organizer's own vote in an event whose voting is open: they give no name and no email. */
@Component({
  selector: 'app-organizer-vote',
  imports: [
    ErrorState,
    GiveWay,
    LoadingState,
    NgTemplateOutlet,
    OrganizerThanks,
    Step,
    StepStack,
    TranslocoPipe,
    VoteConfirm,
    VoteDays,
    VoteTimes,
  ],
  styleUrl: './organizer-vote.scss',
  templateUrl: './organizer-vote.html',
})
export class OrganizerVote {
  readonly event = input.required<ManagedEvent>();
  /** To the event's management: asked for, or as the event no longer takes the vote. */
  readonly leave = output();

  private readonly management = inject(EventManagement);
  private readonly myVotes = inject(MyVotes);
  private readonly session = inject(Session);
  private readonly signingOut = inject(SignOut);

  /** With the options that replaced its own while the organizer chose. */
  protected readonly current: WritableSignal<ManagedEvent> = linkedSignal(() => this.event());
  protected readonly held = resource({
    params: () => this.event(),
    loader: ({ params }) => this.heldVote(params),
  });
  protected readonly hasTimes = computed<boolean>(() =>
    this.current().options.some(({ time }) => time !== null),
  );
  private readonly before = computed(
    () =>
      this.current().organizerVote ?? (this.held.hasValue() ? this.held.value()?.vote.votes : null),
  );
  protected readonly answers: WritableSignal<Answers> = linkedSignal<Answers>(() =>
    resumed(
      this.current().options.map(({ id }) => id),
      this.before() ?? {},
    ),
  );
  protected readonly optionsReplaced = signal(false);
  protected readonly step = signal(1);
  protected readonly confirming: WritableSignal<boolean> = linkedSignal<number, boolean>({
    source: this.step,
    computation: () => false,
  });
  private readonly sending = signal(false);
  protected readonly locked = computed<boolean>(() => this.sending() || this.signingOut.onItsWay());
  private readonly failed = signal<unknown>(null);
  protected readonly failure = requestFailure(() => this.failed());
  protected readonly sent = signal<{ readonly updated: boolean } | null>(null);

  protected async send(): Promise<void> {
    const { participationId } = this.current();
    const held = this.held.hasValue() ? this.held.value() : null;
    this.sending.set(true);
    this.failed.set(null);
    try {
      const answer = await this.management.vote(participationId, this.answers(), held?.token);
      if (answer === 'voted') {
        if (held) this.myVotes.release(participationId, held.token);
        this.sent.set({ updated: this.before() != null });
      } else if (answer === 'refused') {
        this.leave.emit();
      } else {
        this.current.set(answer);
        this.held.set(null);
        this.optionsReplaced.set(true);
        this.confirming.set(false);
        this.step.set(1);
      }
    } catch (error) {
      this.failed.set(error);
    } finally {
      this.sending.set(false);
    }
  }

  /**
   * A vote the organizer had cast from this browser as anybody else, for it to become theirs and
   * not count beside. One that is theirs already goes from the browser: it would show, and could be
   * changed, once they sign out for somebody else to vote. Only a name tells it from the vote of
   * somebody else who used the browser: an anonymous one is left alone, and where the email is
   * asked for the API finds it by itself.
   */
  private async heldVote(event: ManagedEvent): Promise<HeldVote | null> {
    const { participationId, voterIdentity, organizerVote } = event;
    if (voterIdentity === 'anonymous' || !this.myVotes.holds(participationId)) return null;
    await this.session.signedIn();
    const account = this.session.account();
    if (!account || !(await this.management.ofSession(participationId))) return null;
    if (voterIdentity === 'verified') {
      await this.myVotes.releaseOf(participationId, account.email);
      return null;
    }
    const held = await this.myVotes.held(participationId);
    if (held === null || !sameVoterName(held.vote.name ?? '', account.name)) return null;
    if (organizerVote === null) return held;
    // It became theirs, and the answer that said so was lost.
    if (sameAnswers(held.vote.votes, organizerVote)) {
      this.myVotes.release(participationId, held.token);
    }
    return null;
  }
}
