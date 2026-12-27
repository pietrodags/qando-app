import {
  Component,
  type WritableSignal,
  computed,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import { type Option, castVoteEndpoint, publicEventEndpoint } from '@qando/contracts';
import { ApiClient } from '../../core/api/api-client';
import { apiError, apiResource } from '../../core/api/api-resource';
import { type RequestFailure, requestFailure, waiting } from '../../core/api/request-failure';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { NotFoundCard } from '../../shared/ui/not-found-card';
import { GiveWay } from '../../shared/ui/give-way';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { type Answers, allAvailable, resumed } from './answers';
import { MyVotes } from './my-votes';
import { VoteConfirm } from './vote-confirm';
import { VoteDays } from './vote-days';
import { type Ended, type LateNotice, VoteEnded } from './vote-ended';
import { VoteThanks } from './vote-thanks';
import { VoteTimes } from './vote-times';
import { type VoteNotice, VoteWelcome } from './vote-welcome';

type Way = 'quick' | 'confirmed';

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
    ErrorState,
    GiveWay,
    NgTemplateOutlet,
    LoadingState,
    NotFoundCard,
    Step,
    StepStack,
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

  protected readonly event = apiResource(publicEventEndpoint, () => ({ id: this.eventId() }));
  /** Never fails: `MyVotes` answers `unread` when the API cannot. */
  private readonly stored = resource({
    params: () => this.eventId(),
    loader: ({ params }) => this.myVotes.stored(params),
  });
  protected readonly ready = computed(() => this.event.hasValue() && this.stored.hasValue());
  private readonly storedVote = computed(() => {
    const stored = this.stored.hasValue() ? this.stored.value() : null;
    return stored?.kind === 'voted' ? stored.vote : null;
  });
  private readonly replacedOf = signal<string | null>(null);
  protected readonly optionsReplaced = computed<boolean>(
    () => this.replacedOf() === this.eventId(),
  );
  protected readonly notice = computed<VoteNotice | null>(() => {
    if (this.optionsReplaced()) return 'optionsChanged';
    if (this.storedVote() !== null) return 'alreadyVoted';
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
    const notice = this.storedVote() === null ? null : 'voted';
    return { kind: 'closed', title, organizerName, notice };
  });
  protected readonly step: WritableSignal<number> = linkedSignal({
    source: this.eventId,
    computation: () => 1,
  });
  protected readonly name = linkedSignal(() => this.storedVote()?.name ?? '');
  protected readonly answers = linkedSignal<Answers>(() => {
    const ids = this.event.hasValue() ? this.event.value().options.map(({ id }) => id) : [];
    return resumed(ids, this.storedVote()?.votes ?? {});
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

  /**
   * A rate limit is told wherever a vote can be sent, in any event: the API counts every request
   * from the address.
   */
  private failureFor(way: Way): RequestFailure | null {
    const [failure, failed] = [this.failure(), this.failed()];
    const here = failed?.way === way && failed.eventId === this.eventId();
    return here || waiting(failure) ? failure : null;
  }

  protected sendQuickVote(): void {
    const optionIds = this.event.hasValue() ? this.event.value().options.map(({ id }) => id) : [];
    void this.send(allAvailable(optionIds), 'quick');
  }

  protected sendAnswers(): void {
    void this.send(this.answers(), 'confirmed');
  }

  private async send(votes: Answers, way: Way): Promise<void> {
    if (!this.event.hasValue()) return;
    const named = this.event.value().voterIdentity !== 'anonymous';
    const eventId = this.eventId();
    // Read before sending: a refused edit then still knows the page showed a stored vote.
    const showedVote = this.storedVote() !== null;
    this.sending.set(true);
    this.failed.set(null);
    this.replacedOf.set(null);
    try {
      const { link, updated } = await this.myVotes.cast(eventId, {
        ...(named && { name: this.name().trim() }),
        votes,
      });
      this.sent.set({ eventId, link, updated });
    } catch (error) {
      if (optionsChanged(error)) {
        await this.showNewOptions(eventId, way);
        return;
      }
      const refused = refusalOf(error, showedVote);
      // The steps stay, locked, while a closed event is read again: its card then shows once.
      const refusal = refused?.kind === 'closed' ? await this.whyClosed(eventId, refused) : refused;
      if (refusal === null) {
        this.failed.set({ eventId, way, error });
      } else {
        this.refusal.set({ eventId, refusal });
        if ('notice' in refusal && refusal.notice === null && !showedVote) {
          void this.readKeptVote(eventId, refusal);
        }
      }
    } finally {
      this.sending.set(false);
    }
  }

  /** Sets no answers: they follow the event (`answers`), and each of its options is new. */
  private async showNewOptions(eventId: string, way: Way): Promise<void> {
    try {
      const event = await this.api.send(publicEventEndpoint, { params: { id: eventId } });
      if (eventId !== this.eventId()) return;
      this.event.set(event);
      this.replacedOf.set(eventId);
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

function optionsChanged(error: unknown): boolean {
  const refused = apiError(castVoteEndpoint, error);
  return refused?.status === 409 && refused.body.error.code === 'OPTIONS_CHANGED';
}

function refusalOf(error: unknown, showedVote: boolean): Refusal | null {
  // The edit endpoint answers these statuses with the same bodies as the cast.
  const refused = apiError(castVoteEndpoint, error);
  switch (refused?.status) {
    case 409:
      return { kind: 'closed', notice: showedVote ? 'lateEdit' : null };
    case 410:
      return { kind: 'cancelled', title: refused.body.error.title };
    case 404:
      return { kind: 'notFound' };
    default:
      return null;
  }
}
