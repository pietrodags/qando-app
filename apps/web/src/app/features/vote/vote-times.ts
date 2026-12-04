import {
  Component,
  DestroyRef,
  ElementRef,
  type WritableSignal,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { zoneCity } from './display';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Option } from '@qando/contracts';
import type { VoteState } from '@qando/domain';
import { ColumnHeader } from '../../shared/ui/column-header';
import { Dialog } from '../../shared/ui/dialog';
import { LongPress } from '../../shared/ui/long-press';
import { screenMatches } from '../../shared/ui/screen-matches';
import { screenRoom } from '../../shared/ui/screen-room';
import { ScrollFold } from '../../shared/ui/scroll-fold';
import { StepPager } from '../../shared/ui/step-pager';
import { type Answers, toggled, withPreferred } from './answers';
import { type TimeBlock, type TimeColumn, type TimePage, timePages } from './time-pages';

const TOUCH_QUERY = '(pointer: coarse)';
/** The tablet breakpoint, `$tablet` of `_breakpoints.scss`. */
const WIDE_QUERY = '(min-width: 650px)';
/**
 * Where the step is narrower, two columns of their usual width: three of their most (302 px with
 * their gaps) fill the step, and the year upright beside them, in the card's margin (the card's
 * padding and border, 21 px, against the year's 13 px and its 8 px from the columns), would come
 * less than 4 px inside the card. The step's width, not the window's: the room the page keeps for
 * a classic scrollbar is not the step's.
 */
const THREE_COLUMNS_MIN_PX = 311;

const STATES: readonly VoteState[] = ['available', 'preferred', 'unavailable'];

let nextHintId = 0;

interface ClockTime {
  readonly hour: string;
  readonly minutes: string;
}

interface ColumnDays {
  readonly start: string;
  readonly end: string | null;
}

interface Expanded {
  readonly column: TimeColumn;
  /** The index of the time to bring into sight; `null` leaves the column at its top. */
  readonly reveal: number | null;
}

@Component({
  selector: 'app-vote-times',
  imports: [
    ColumnHeader,
    Dialog,
    LongPress,
    NgTemplateOutlet,
    ScrollFold,
    StepPager,
    TranslocoPipe,
  ],
  styleUrl: './vote-times.scss',
  templateUrl: './vote-times.html',
})
export class VoteTimes {
  readonly options = input.required<readonly Option[]>();
  readonly answers = model.required<Answers>();
  readonly timeZone = input.required<string>();
  readonly back = output();
  readonly done = output();

  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();

  protected readonly touch = window.matchMedia(TOUCH_QUERY).matches;
  protected readonly states = STATES;
  protected readonly hintId = `vote-times-hint-${String((nextHintId += 1))}`;
  /** How the last pointer touched a time: a double tap is not a double-click. */
  protected lastPointer = '';

  private readonly wide = screenMatches(WIDE_QUERY);
  /** 0 until the step is laid out. */
  private readonly stepWidth = signal(0);
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly perPage = computed<number>(() => {
    if (this.wide()) return 4;
    const width = this.stepWidth();
    return width > 0 && width < THREE_COLUMNS_MIN_PX ? 2 : 3;
  });
  protected readonly phone = computed(() => !this.wide());
  protected readonly expanded = signal<Expanded | null>(null);
  /**
   * A list of at most one, so that `@for` builds a new dialog for each opening: one opened again
   * before the page removed the one just closed (back, then a tap at once) is left alone by the old
   * one's late `close`.
   */
  protected readonly openings = computed<readonly Expanded[]>(() => {
    const expanded = this.expanded();
    return expanded === null ? [] : [expanded];
  });
  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');
  /**
   * The answers as the voter came into the step: they decide which days have a column, so a day
   * whose last time turns unavailable keeps its column until the step is opened again. A
   * computed signal that tracks nothing is read once and then kept.
   */
  private readonly entryAnswers = computed(() => untracked(this.answers));
  private readonly pages = computed<readonly TimePage[]>(() =>
    timePages(this.options(), this.entryAnswers(), this.perPage()),
  );
  protected readonly pageCount = computed<number>(() => this.pages().length);
  /**
   * Back on the first page when a page comes to hold more or fewer columns: the pages are others.
   */
  protected readonly page: WritableSignal<number> = linkedSignal<number, number>({
    source: this.perPage,
    computation: () => 0,
  });
  protected readonly columns = computed<readonly TimeColumn[]>(
    () => this.pages()[this.page()]?.columns ?? [],
  );
  private readonly scrollers = viewChildren(ScrollFold);
  private readonly foldRows = viewChildren<ElementRef<HTMLElement>>('foldRow');
  protected readonly folds = computed(() => this.scrollers().some((box) => box.folded()));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** Only the page's boxes count, not the modal's. */
  protected readonly boxLimit = screenRoom(
    this.host,
    { boxes: '.columns .blocks', end: '.nav' },
    () => {
      // Read for the measure to be taken again when the page of columns changes, and after the
      // render in which the rows of the arrows come or go, before the browser draws the boxes.
      this.columns();
      this.foldRows();
      return !this.wide();
    },
  );
  protected readonly firstYear = computed(() => this.pages()[this.page()]?.years[0] ?? '');
  protected readonly secondYear = computed(() => this.pages()[this.page()]?.years[1] ?? '');
  protected readonly zoneCity = computed(() => zoneCity(this.timeZone()));

  private readonly dayFormat = new Intl.DateTimeFormat(this.locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

  constructor() {
    // The step's width, read before the browser first shows it. A classic scrollbar, which a page
    // of columns may bring or take away, must not change it, or the voter's page of columns would
    // change: the page keeps the scrollbar's room all the time (`scrollbar-gutter` in
    // `_base.scss`).
    afterNextRender({
      earlyRead: () => this.host.clientWidth,
      write: (width) => {
        this.stepWidth.set(width);
      },
    });
    // Older browsers without it keep the first width.
    const laidOut =
      'ResizeObserver' in window
        ? new ResizeObserver(() => {
            this.stepWidth.set(this.host.clientWidth);
          })
        : undefined;
    laidOut?.observe(this.host);
    inject(DestroyRef).onDestroy(() => {
      laidOut?.disconnect();
    });
    // Once the modal is open (the dialog opens in the write phase), the time to show scrolls in.
    afterRenderEffect({
      read: () => {
        const box = this.sheet()?.nativeElement;
        const reveal = untracked(this.expanded)?.reveal ?? null;
        if (box === undefined || reveal === null) return;
        box.children[reveal]?.scrollIntoView({ block: 'nearest' });
      },
    });
  }

  protected expand(column: TimeColumn, reveal: number | null): void {
    this.expanded.set({ column, reveal });
  }

  protected closed(opening: Expanded): void {
    this.expanded.update((current) => (current === opening ? null : current));
  }

  protected daysOf(column: TimeColumn): ColumnDays {
    const { dates } = column;
    return dates.kind === 'single'
      ? { start: dates.date, end: null }
      : { start: dates.start, end: dates.end };
  }

  /** "lunes, 6 de julio, 18:00–20:30: Disponible". */
  protected blockName(column: TimeColumn, block: TimeBlock): string {
    const state = this.answers()[block.optionId] ?? 'available';
    const stateName: string = this.transloco.translate(`vote.days.state.${state}`);
    return this.transloco.translate('vote.times.block', {
      date: this.datesName(column),
      time: this.timeName(block.time),
      state: stateName,
    });
  }

  /** "lunes, 6 de julio"; a range, "sábado, 11 de julio a domingo, 12 de julio". */
  protected datesName(column: TimeColumn): string {
    const { start, end } = this.daysOf(column);
    const named = (date: string): string => this.dayFormat.format(Date.parse(date));
    return end === null ? named(start) : this.span(named(start), named(end));
  }

  /**
   * "9:00", "18:00–20:30" or "Sin horario". A range keeps its times together, as the block shows
   * them, so a voice user can say what they see (WCAG 2.5.3).
   */
  private timeName(time: Option['time']): string {
    if (time === null) return this.transloco.translate('common.noTime');
    if (time.kind === 'single') return this.label(time.at);
    return this.transloco.translate('vote.times.timeSpan', {
      start: this.label(time.start),
      end: this.label(time.end),
    });
  }

  protected clock(time: string): ClockTime {
    return { hour: String(Number(time.slice(0, 2))), minutes: time.slice(3) };
  }

  protected toggle(optionId: string): void {
    this.answers.update((answers) => toggled(answers, optionId));
  }

  protected prefer(optionId: string): void {
    this.answers.update((answers) => withPreferred(answers, optionId));
  }

  private span(start: string, end: string): string {
    return this.transloco.translate('vote.times.span', { start, end });
  }

  private label(time: string): string {
    const { hour, minutes } = this.clock(time);
    return `${hour}:${minutes}`;
  }
}
