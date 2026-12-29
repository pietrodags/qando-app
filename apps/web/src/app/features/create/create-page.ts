import {
  Component,
  Injector,
  type WritableSignal,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Session } from '../../core/auth/session';
import { SignOut } from '../../core/auth/sign-out';
import { GiveWay } from '../../shared/ui/give-way';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { CreateDone } from './create-done';
import { type DateSelection, asksForTimes } from './date-selection';
import { WizardDates } from './wizard-dates';
import { WizardDetails } from './wizard-details';
import {
  type CodeWait,
  type EventDetails,
  type EventEnding,
  WizardDrafts,
  afterSignOut,
  lastStepOf,
  newDraft,
} from './wizard-draft';
import { type CreatedEvent, WizardFinish } from './wizard-finish';
import { WizardSummary } from './wizard-summary';
import { WizardTimes } from './wizard-times';

const TIMES_STEP = 3;

/** The page holds what each step asks, so that a step that folds into its tab loses nothing. */
@Component({
  selector: 'app-create-page',
  imports: [
    CreateDone,
    GiveWay,
    StepStack,
    Step,
    TranslocoPipe,
    WizardDates,
    WizardDetails,
    WizardFinish,
    WizardSummary,
    WizardTimes,
  ],
  styleUrl: './create-page.scss',
  templateUrl: './create-page.html',
})
export class CreatePage {
  private readonly drafts = inject(WizardDrafts);
  private readonly router = inject(Router);
  private readonly session = inject(Session);
  private readonly injector = inject(Injector);
  private readonly opening = this.drafts.opening();
  protected readonly draftId = signal<string>(this.opening.id);
  protected readonly step = signal<number>(this.opening.step);
  /**
   * Kept on the other steps, so that step 3 keeps what it shows while it folds or fades away.
   */
  protected readonly summary: WritableSignal<boolean> = linkedSignal<number, boolean>({
    source: this.step,
    computation: (step, previous) => {
      if (!previous) return this.opening.summary;
      return step === TIMES_STEP ? previous.source > TIMES_STEP : previous.value;
    },
  });
  protected readonly place: WritableSignal<number> = linkedSignal<number, number>({
    source: this.step,
    computation: (step, previous) => {
      if (!previous || (step === TIMES_STEP && previous.source < TIMES_STEP)) return 0;
      return previous.value;
    },
  });
  protected readonly details = this.untilSignOut<EventDetails>(
    this.opening.details,
    afterSignOut.details,
  );
  protected readonly dates = signal<DateSelection>(this.opening.dates);
  protected readonly phrase = signal<string>(this.opening.phrase);
  protected readonly timesAsked = computed<boolean>(() => asksForTimes(this.dates()));
  protected readonly lastStep = computed<number>(() => lastStepOf(this.dates()));
  protected readonly month = signal<string>(this.opening.month);
  protected readonly ending = this.untilSignOut<EventEnding>(
    this.opening.ending,
    afterSignOut.ending,
  );
  protected readonly code = this.untilSignOut<CodeWait | null>(
    this.opening.code,
    afterSignOut.code,
  );
  protected readonly sending = signal(false);
  protected readonly locked = computed<boolean>(() => this.sending() || this.code() !== null);
  protected readonly created = signal<CreatedEvent | null>(null);

  private readonly stack = viewChild(StepStack);
  private readonly finishStep = viewChild(WizardFinish);

  constructor() {
    inject(SignOut).stayOn({
      // An event on its way may be stored: there is nothing left to go on with.
      halfDone: () => !this.sending() && this.drafts.halfMade() !== null,
      signedOut: () => {
        const finish = this.finishStep();
        if (finish) finish.signedOut();
        else this.focusCardIfFree();
      },
    });
    effect(() => {
      if (this.created()) {
        this.drafts.forget();
        return;
      }
      this.drafts.keep({
        id: this.draftId(),
        step: this.step(),
        summary: this.summary(),
        details: this.details(),
        dates: this.dates(),
        phrase: this.phrase(),
        month: this.month(),
        ending: this.ending(),
        code: this.code(),
      });
    });
  }

  private focusCardIfFree(): void {
    afterNextRender(
      () => {
        if (document.activeElement === document.body) this.stack()?.focusCard();
      },
      { injector: this.injector },
    );
  }

  protected showSummary(shown: boolean): void {
    this.summary.set(shown);
    this.stack()?.focusCard();
  }

  protected finish(event: CreatedEvent): void {
    if (event.votingOpen) this.created.set(event);
    // "¡Hecho!" would ask to share a link nobody can vote with any more.
    else void this.router.navigate(['/manage', event.participationId]);
  }

  protected startAgain(): void {
    const draft = newDraft();
    this.draftId.set(draft.id);
    this.step.set(draft.step);
    this.details.set(draft.details);
    this.dates.set(draft.dates);
    this.phrase.set(draft.phrase);
    this.month.set(draft.month);
    this.ending.set(draft.ending);
    this.code.set(draft.code);
    this.sending.set(false);
    this.created.set(null);
  }

  private untilSignOut<T>(opening: T, left: (value: T) => T): WritableSignal<T> {
    return linkedSignal<number, T>({
      source: this.session.signOuts,
      computation: (_signOuts, previous) => (previous ? left(previous.value) : opening),
    });
  }
}
