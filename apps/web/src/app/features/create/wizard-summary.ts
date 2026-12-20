import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  type Signal,
  type WritableSignal,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ColumnHeader } from '../../shared/ui/column-header';
import { ScrollFold } from '../../shared/ui/scroll-fold';
import { TOUCH_QUERY, screenMatches } from '../../shared/ui/screen-matches';
import { Grow, Swap, SwapCut, SwapFoot } from '../../shared/ui/motion';
import { screenRoom } from '../../shared/ui/screen-room';
import { type StepFinish, StepPager } from '../../shared/ui/step-pager';
import { STEP_CARD } from '../../shared/ui/step-stack';
import { foldOf } from '../vote/time-pages';
import { clockLabel } from '../vote/display';
import { ColumnArrow } from './column-arrow';
import { ColumnStrip, columnsOnScreen } from './column-strip';
import { type DateSelection, isFull, withTimes } from './date-selection';
import { type DayTime, type DayTimes, timesOf } from './day-times';
import { HourColumn } from './hour-column';
import { underHours } from './column-step';
import { OptionCounter, isCounting } from './option-counter';
import { PartHandover } from './part-handover';
import { SaveOffer } from './save-offer';
import { type ColumnWindow, type ColumnYears, type TimeColumn, columnWindow } from './time-columns';
import { today } from './today';

/** The tablet breakpoint of the stylesheets (`_breakpoints.scss`). */
const WIDE_QUERY = '(min-width: 650px)';

/**
 * How long the arrow forward takes no press after it closed a column: the second press of a double
 * click would otherwise leave the step the first press kept it on.
 */
const ARROW_REST_MS = 400;

interface Clock {
  readonly hour: string;
  readonly minutes: string;
}

type SummaryOption =
  | { readonly kind: 'single'; readonly key: string; readonly name: string; readonly at: Clock }
  | {
      readonly kind: 'range';
      readonly key: string;
      readonly name: string;
      readonly start: Clock;
      readonly end: Clock;
    }
  | { readonly kind: 'whole-day'; readonly key: string };

interface ForwardArrow {
  readonly label: string;
  readonly icon: 'arrow' | 'check' | 'chevron-up';
}

type SummaryColumn = TimeColumn & {
  readonly key: string;
  readonly name: string;
  readonly edit?: string;
  readonly options: readonly SummaryOption[];
  readonly fold: number | null;
};

@Component({
  selector: 'app-wizard-summary',
  hostDirectives: [Swap],
  imports: [
    ColumnArrow,
    ColumnHeader,
    ColumnStrip,
    Grow,
    HourColumn,
    OptionCounter,
    SaveOffer,
    ScrollFold,
    StepPager,
    Swap,
    SwapCut,
    SwapFoot,
    TranslocoPipe,
  ],
  styleUrl: './wizard-summary.scss',
  templateUrl: './wizard-summary.html',
  host: {
    '(document:keydown.escape)': 'escape()',
    '(document:click)': 'clicked($event)',
  },
})
export class WizardSummary {
  readonly selection = model.required<DateSelection>();
  /**
   * The first column the organizer asked to see, shared with the times so that each opens on the
   * columns the other showed: the window says where it can be.
   */
  readonly place = model(0);
  readonly finish = input<StepFinish | null>(null);
  readonly back = output();
  readonly next = output();

  private readonly transloco = inject(TranslocoService);
  private readonly dayFormat = new Intl.DateTimeFormat(this.transloco.getActiveLang(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  private readonly today = today();
  protected readonly visible = columnsOnScreen();
  private readonly window = computed<ColumnWindow>(() =>
    columnWindow(this.selection(), this.place(), this.visible(), this.today),
  );
  protected readonly first = computed<number>(() => this.window().first);
  protected readonly places = computed<number>(() => this.window().places);
  protected readonly columns = computed<readonly SummaryColumn[]>(() =>
    this.window().columns.map((column) => this.viewOf(column)),
  );
  protected readonly years = computed<ColumnYears>(() => this.window().years);
  protected readonly forward = computed<ForwardArrow>(() => {
    if (this.correcting()) {
      return { label: this.transloco.translate('create.summary.close'), icon: 'chevron-up' };
    }
    const finish = this.finish();
    return finish
      ? { label: finish.label, icon: 'check' }
      : { label: this.transloco.translate('create.summary.next'), icon: 'arrow' };
  });

  protected readonly touch = window.matchMedia(TOUCH_QUERY).matches;
  protected readonly opened = signal<string | null>(null);
  /** Whether the open column was opened with its "Editar", which only the keyboard presses. */
  protected readonly openedFromHint = signal(false);
  readonly correcting: Signal<boolean> = computed(() => this.opened() !== null);
  private readonly openColumn = viewChild(HourColumn);
  protected readonly editingSaved: WritableSignal<boolean> = linkedSignal<string | null, boolean>({
    source: this.opened,
    computation: () => false,
  });
  protected readonly full = computed<boolean>(() => isFull(this.selection()));
  private readonly offer = viewChild(SaveOffer);
  protected readonly saving = computed<boolean>(() => this.offer()?.shown() ?? false);
  protected readonly savable = computed<boolean>(() => {
    const opened = this.opened();
    return opened !== null && (this.selection().times[opened]?.marked.length ?? 0) > 0;
  });

  private readonly wide = screenMatches(WIDE_QUERY);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly counting = computed<boolean>(() => isCounting(this.selection()));
  protected readonly roomChange = computed<string | null>(() =>
    this.wide() ? null : underHours(this.selection()),
  );
  /** Measured as a column opens, so that it is drawn at once with the hours it keeps. */
  protected readonly room = screenRoom(this.host, { boxes: '.hours', end: STEP_CARD }, () => {
    // Read for the measure to be taken again in the render in which a time is saved or deleted.
    this.selection();
    return !this.wide() && this.opened() !== null;
  });
  private readonly handover = inject(PartHandover);
  private arrowClosedAt = Number.NEGATIVE_INFINITY;

  constructor() {
    this.handover.arrive(inject(DestroyRef));
  }

  protected goBack(): void {
    this.handover.leave();
    this.back.emit();
  }

  protected moveTo(place: number): void {
    this.openColumn()?.settle();
    this.opened.set(null);
    this.place.set(place);
  }

  protected setTimes(date: string, times: DayTimes): void {
    this.selection.update((selection) => withTimes(selection, date, times));
  }

  protected clicked(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('.open, app-save-offer')) return;
    const column = target.closest('.fold-arrow')
      ? null
      : target.closest<HTMLElement>('[data-opens]');
    const date = column && this.host.contains(column) ? (column.dataset['opens'] ?? null) : null;
    if (date !== null && this.finish()?.busy) return;
    this.opened.set(date);
    this.openedFromHint.set(target.closest('.edit') !== null);
    if (date !== null) this.focusOnceDrawn('.open app-hour-column');
  }

  /** An open column is closed first, so that the arrow leaves the step from the summary as seen. */
  protected closeOrLeave(): void {
    if (!this.correcting()) {
      if (performance.now() - this.arrowClosedAt >= ARROW_REST_MS) this.next.emit();
      return;
    }
    this.arrowClosedAt = performance.now();
    this.openColumn()?.settle();
    this.closeBack();
  }

  /** Escape undoes the edit of a saved time first, as the column itself does; then it closes. */
  protected escape(): void {
    if (!this.editingSaved()) this.closeBack();
  }

  private closeBack(): void {
    const date = this.opened();
    if (date === null) return;
    this.opened.set(null);
    this.focusOnceDrawn(`[data-opens="${date}"] .edit`);
  }

  private focusOnceDrawn(selector: string): void {
    afterNextRender(
      () => {
        this.host.querySelector<HTMLElement>(selector)?.focus();
      },
      { injector: this.injector },
    );
  }

  private viewOf(column: TimeColumn): SummaryColumn {
    if (column.kind === 'range') {
      const name = this.transloco.translate('create.times.rangeName', {
        start: this.dayName(column.start),
        end: this.dayName(column.end),
      });
      return { ...column, key: `${column.start}/${column.end}`, name, ...this.optionsOf([]) };
    }
    const times = timesOf(column.times);
    const name = this.dayName(column.date);
    return {
      ...column,
      key: column.date,
      name,
      edit: this.transloco.translate('create.summary.editColumn', { day: name }),
      ...this.optionsOf(times),
    };
  }

  private optionsOf(times: readonly DayTime[]): Pick<SummaryColumn, 'options' | 'fold'> {
    if (times.length === 0) return { options: [{ kind: 'whole-day', key: 'day' }], fold: null };
    return { options: times.map((time) => this.optionOf(time)), fold: foldOf(times) };
  }

  private optionOf(time: DayTime): SummaryOption {
    if (time.kind === 'single') {
      return { kind: 'single', key: time.at, name: clockLabel(time.at), at: clockOf(time.at) };
    }
    const name = this.transloco.translate('vote.times.timeSpan', {
      start: clockLabel(time.start),
      end: clockLabel(time.end),
    });
    return {
      kind: 'range',
      key: `${time.start}-${time.end}`,
      name,
      start: clockOf(time.start),
      end: clockOf(time.end),
    };
  }

  private dayName(date: string): string {
    return this.dayFormat.format(Date.parse(date));
  }
}

function clockOf(time: string): Clock {
  return { hour: String(Number(time.slice(0, 2))), minutes: time.slice(2) };
}
