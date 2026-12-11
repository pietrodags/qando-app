import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ColumnHeader } from '../../shared/ui/column-header';
import { TOUCH_QUERY, screenMatches } from '../../shared/ui/screen-matches';
import { Grow, Swap, SwapCut, SwapFoot } from '../../shared/ui/motion';
import { screenRoom } from '../../shared/ui/screen-room';
import { StepPager } from '../../shared/ui/step-pager';
import { STEP_CARD } from '../../shared/ui/step-stack';
import { ColumnStrip, columnsOnScreen } from './column-strip';
import { type DateSelection, isFull, withTimes } from './date-selection';
import type { DayTimes } from './day-times';
import { HourColumn } from './hour-column';
import { underHours } from './column-step';
import { OptionCounter, isCounting } from './option-counter';
import { ColumnArrow } from './column-arrow';
import { PartHandover } from './part-handover';
import { SaveOffer } from './save-offer';
import { type ColumnWindow, type ColumnYears, type TimeColumn, columnWindow } from './time-columns';
import { today } from './today';

/** The tablet breakpoint of the stylesheets (`_breakpoints.scss`). */
const WIDE_QUERY = '(min-width: 650px)';

type ColumnView = TimeColumn & { readonly key: string; readonly name: string };

@Component({
  selector: 'app-wizard-times',
  hostDirectives: [Swap],
  imports: [
    ColumnArrow,
    ColumnHeader,
    ColumnStrip,
    Grow,
    HourColumn,
    OptionCounter,
    SaveOffer,
    StepPager,
    SwapCut,
    SwapFoot,
    TranslocoPipe,
  ],
  styleUrl: './wizard-times.scss',
  templateUrl: './wizard-times.html',
})
export class WizardTimes {
  readonly selection = model.required<DateSelection>();
  /**
   * The first column the organizer asked to see, shared with the summary of the times so that
   * each opens on the columns the other showed: the window says where it can be.
   */
  readonly place = model(0);
  readonly back = output();
  readonly next = output();

  private readonly transloco = inject(TranslocoService);
  private readonly dayFormat = new Intl.DateTimeFormat(this.transloco.getActiveLang(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  private readonly wide = screenMatches(WIDE_QUERY);
  private readonly today = today();
  protected readonly visible = columnsOnScreen();
  private readonly window = computed<ColumnWindow>(() =>
    columnWindow(this.selection(), this.place(), this.visible(), this.today),
  );
  protected readonly first = computed<number>(() => this.window().first);
  protected readonly places = computed<number>(() => this.window().places);
  protected readonly columns = computed<readonly ColumnView[]>(() =>
    this.window().columns.map((column) => this.viewOf(column)),
  );
  protected readonly full = computed<boolean>(() => isFull(this.selection()));
  protected readonly editedOn = signal<string | null>(null);
  protected readonly touch = window.matchMedia(TOUCH_QUERY).matches;
  private readonly offer = viewChild(SaveOffer);
  protected readonly saving = computed<boolean>(() => this.offer()?.shown() ?? false);
  protected readonly savable = computed<boolean>(() =>
    this.columns().some(
      (column) => column.onScreen && column.kind === 'day' && column.times.marked.length > 0,
    ),
  );
  protected readonly years = computed<ColumnYears>(() => this.window().years);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly counting = computed<boolean>(() => isCounting(this.selection()));
  protected readonly roomChange = computed<string | null>(() =>
    this.wide() ? null : underHours(this.selection()),
  );
  /** The trash that comes where its place (`aside`) is not kept makes the step taller. */
  protected readonly room = screenRoom(
    this.host,
    { boxes: '.hours', end: STEP_CARD, aside: '.clear-place' },
    () => {
      // Read for the measure to be taken again in the render in which a time is saved or deleted.
      this.selection();
      return !this.wide();
    },
  );
  private readonly handover = inject(PartHandover);

  constructor() {
    this.handover.arrive(inject(DestroyRef));
  }

  protected goOn(): void {
    this.handover.leave();
    this.next.emit();
  }

  protected setEdited(date: string, editing: boolean): void {
    // One that ends after another has begun leaves that other's.
    if (editing) this.editedOn.set(date);
    else if (this.editedOn() === date) this.editedOn.set(null);
  }

  protected setTimes(date: string, times: DayTimes): void {
    this.selection.update((selection) => withTimes(selection, date, times));
  }

  private viewOf(column: TimeColumn): ColumnView {
    if (column.kind === 'day') {
      return { ...column, key: column.date, name: this.dayName(column.date) };
    }
    const start = this.dayName(column.start);
    const end = this.dayName(column.end);
    return {
      ...column,
      key: `${column.start}/${column.end}`,
      name: this.transloco.translate('create.times.rangeName', { start, end }),
    };
  }

  private dayName(date: string): string {
    return this.dayFormat.format(Date.parse(date));
  }
}
