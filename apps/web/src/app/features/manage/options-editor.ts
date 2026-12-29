import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  type WritableSignal,
  computed,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { ManagedEvent, Option } from '@qando/contracts';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { Unfold } from '../../shared/ui/motion';
import { Step, StepStack } from '../../shared/ui/step-stack';
import { Toaster } from '../../shared/ui/toast';
import {
  type DateSelection,
  NO_DATES,
  asksForTimes,
  proposedOptions,
  selectionOf,
} from '../create/date-selection';
import { monthOf } from '../create/month-grid';
import type { NoticeLine } from '../create/notice-box';
import { today } from '../create/today';
import { WizardDates } from '../create/wizard-dates';
import { WizardSummary } from '../create/wizard-summary';
import { WizardTimes } from '../create/wizard-times';
import { OptionLabels } from '../results/option-labels';
import { backTrail } from '../../shared/ui/back-link';
import { backToManagement, type OptionsNotSaved } from './back-to-management';
import { EventManagement, optionsLock } from './event-management';

const TIMES_STEP = 2;

interface Draft {
  readonly timeZone: string;
  readonly selection: DateSelection;
  readonly month: string;
  readonly notices: readonly NoticeLine[];
  readonly replacing: readonly string[];
  readonly voted: boolean;
}

function firstDayOf(option: Option): string {
  return option.dates.kind === 'single' ? option.dates.date : option.dates.start;
}

function lastDayOf(option: Option): string {
  return option.dates.kind === 'single' ? option.dates.date : option.dates.end;
}

@Component({
  selector: 'app-options-editor',
  imports: [
    ErrorState,
    LoadingState,
    NgTemplateOutlet,
    RouterLink,
    Step,
    StepStack,
    TranslocoPipe,
    Unfold,
    WizardDates,
    WizardSummary,
    WizardTimes,
  ],
  styleUrl: './options-editor.scss',
  templateUrl: './options-editor.html',
})
export class OptionsEditor {
  /** The route's parameter of this name. */
  readonly eventId = input.required<string>();

  protected readonly trail = backTrail();
  private readonly management = inject(EventManagement);
  private readonly router = inject(Router);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);
  private readonly labels = inject(OptionLabels);
  private present = true;

  protected readonly view = resource<Draft | null, string>({
    params: () => this.eventId(),
    loader: async ({ params: eventId }) => {
      const read = await this.management.read(eventId);
      if (read.kind === 'managed' && optionsLock(read.event) === null) {
        return this.draftOf(read.event);
      }
      this.back(eventId);
      return null;
    },
  });
  private readonly draft = computed<Draft | null>(() =>
    this.view.hasValue() ? this.view.value() : null,
  );

  protected readonly step = signal(1);
  protected readonly dates: WritableSignal<DateSelection> = linkedSignal<
    Draft | null,
    DateSelection
  >({
    source: this.draft,
    computation: (draft) => draft?.selection ?? NO_DATES,
  });
  protected readonly month: WritableSignal<string> = linkedSignal<Draft | null, string>({
    source: this.draft,
    computation: (draft) => draft?.month ?? '',
  });
  protected readonly notices: WritableSignal<readonly NoticeLine[]> = linkedSignal<
    Draft | null,
    readonly NoticeLine[]
  >({
    source: this.draft,
    computation: (draft) => draft?.notices ?? [],
  });
  /** The organizer's own vote goes with the options, and they are told before they save. */
  protected readonly deletesVote: WritableSignal<boolean> = linkedSignal<Draft | null, boolean>({
    source: this.draft,
    computation: (draft) => draft?.voted ?? false,
  });
  protected readonly phrase = signal('');
  protected readonly summary = signal(false);
  protected readonly place = signal(0);
  protected readonly timesAsked = computed<boolean>(() => asksForTimes(this.dates()));
  protected readonly saving = signal(false);
  protected readonly failed = signal(false);

  private readonly stack = viewChild.required(StepStack);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.present = false;
    });
  }

  protected datesDone(replacing: readonly string[]): void {
    if (!this.timesAsked()) {
      void this.save(replacing);
      return;
    }
    this.summary.set(false);
    this.step.set(TIMES_STEP);
  }

  protected showSummary(shown: boolean): void {
    this.summary.set(shown);
    this.stack().focusCard();
  }

  protected async save(replacing: readonly string[]): Promise<void> {
    const eventId = this.eventId();
    this.saving.set(true);
    this.failed.set(false);
    try {
      const answer = await this.management.replaceOptions(
        eventId,
        proposedOptions(this.dates()),
        replacing,
        this.deletesVote(),
      );
      if (answer === 'ownVoteMeanwhile') {
        this.saving.set(false);
        this.deletesVote.set(true);
        return;
      }
      if (answer === 'saved' && this.present) {
        this.toaster.show(this.transloco.translate('manage.editor.saved'));
      }
      this.back(eventId, answer === 'saved' || answer === 'refused' ? null : answer);
    } catch {
      this.saving.set(false);
      this.failed.set(true);
    }
  }

  protected retry(replacing: readonly string[], dates: WizardDates | undefined): void {
    if (dates) dates.goOn();
    else void this.save(replacing);
  }

  private back(eventId: string, notSaved: OptionsNotSaved | null = null): void {
    if (this.present) backToManagement(this.router, eventId, notSaved, this.trail().back?.state);
  }

  private draftOf(event: ManagedEvent): Draft {
    const first = today(event.timeZone);
    const left = event.options.filter((option) => firstDayOf(option) >= first);
    const gone = event.options.filter((option) => firstDayOf(option) < first);
    return {
      timeZone: event.timeZone,
      selection: selectionOf(left),
      month: monthOf(left[0] === undefined ? first : firstDayOf(left[0])),
      notices: gone.map((option) => ({
        lead: this.labels.plain(option),
        text: this.transloco.translate(
          lastDayOf(option) >= first ? 'manage.editor.begun' : 'manage.editor.gone',
        ),
      })),
      replacing: event.options.map((option) => option.id),
      voted: event.organizerVote !== null,
    };
  }
}
