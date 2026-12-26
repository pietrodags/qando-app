import {
  Component,
  type WritableSignal,
  computed,
  effect,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { GiveWay } from '../../shared/ui/give-way';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { CreateDone } from './create-done';
import { type DateSelection, asksForTimes } from './date-selection';
import { WizardDates } from './wizard-dates';
import { WizardDetails } from './wizard-details';
import {
  type EventDetails,
  forgetDraft,
  keepDraft,
  lastStepOf,
  newDraft,
  openingDraft,
} from './wizard-draft';
import {
  type CodeWait,
  type CreatedEvent,
  type EventEnding,
  type SentEvent,
  WizardFinish,
} from './wizard-finish';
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
  private readonly opening = openingDraft();
  protected readonly step = signal<number>(this.opening.step);
  /**
   * Step 3 shows the summary of its times, not the times. Kept on the other steps, so that step 3
   * keeps what it shows while it folds or fades away.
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
  protected readonly details = signal<EventDetails>(this.opening.details);
  protected readonly dates = signal<DateSelection>(this.opening.dates);
  protected readonly phrase = signal<string>(this.opening.phrase);
  protected readonly timesAsked = computed<boolean>(() => asksForTimes(this.dates()));
  protected readonly lastStep = computed<number>(() => lastStepOf(this.dates()));
  protected readonly month = signal<string>(this.opening.month);
  protected readonly ending = signal<EventEnding>(this.opening.ending);
  protected readonly sent = signal<SentEvent | null>(this.opening.sent);
  protected readonly code = signal<CodeWait | null>(this.opening.code);
  protected readonly sending = signal(false);
  protected readonly locked = computed<boolean>(() => this.sending() || this.code() !== null);
  protected readonly created = signal<CreatedEvent | null>(null);

  private readonly stack = viewChild(StepStack);

  constructor() {
    effect(() => {
      if (this.created()) {
        forgetDraft();
        return;
      }
      keepDraft({
        step: this.step(),
        summary: this.summary(),
        details: this.details(),
        dates: this.dates(),
        phrase: this.phrase(),
        month: this.month(),
        ending: this.ending(),
        sent: this.sent(),
        code: this.code(),
      });
    });
  }

  protected showSummary(shown: boolean): void {
    this.summary.set(shown);
    this.stack()?.focusCard();
  }

  protected startAgain(): void {
    const draft = newDraft();
    this.step.set(draft.step);
    this.details.set(draft.details);
    this.dates.set(draft.dates);
    this.phrase.set(draft.phrase);
    this.month.set(draft.month);
    this.ending.set(draft.ending);
    this.sent.set(draft.sent);
    this.code.set(draft.code);
    this.sending.set(false);
    this.created.set(null);
  }
}
