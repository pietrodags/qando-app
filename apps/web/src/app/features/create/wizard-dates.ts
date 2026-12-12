import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  type OnInit,
  type WritableSignal,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { latestOptionDate } from '@qando/domain';
import { type CalendarWords, calendarWords } from '../../shared/ui/calendar-words';
import { AskFirstButton } from '../../shared/ui/ask-first-button';
import { endFades } from '../../shared/ui/end-fades';
import { HoldRepeat } from '../../shared/ui/hold-repeat';
import { HoldRing } from '../../shared/ui/hold-ring';
import { LongPress } from '../../shared/ui/long-press';
import { Grow, Swap, Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { SideSlide, type SlideEnd } from '../../shared/ui/side-slide';
import { Switch } from '../../shared/ui/switch';
import type { StepFinish } from '../../shared/ui/step-pager';
import { Toaster } from '../../shared/ui/toast';
import { Tooltip } from '../../shared/ui/tooltip';
import {
  type DateRange,
  type DateSelection,
  type Drag,
  dragDays,
  firstMarked,
  hasDates,
  holdDay,
  pressDay,
  rangeOn,
  removeSaved,
  saveRange,
  withTimesAsked,
  withoutDates,
  withoutDatesBefore,
} from './date-selection';
import { DayDrag, type DayDragSpan, type DayDrop } from './day-drag';
import {
  type DayMove,
  type DaySpan,
  type GridDay,
  type MonthGrid,
  addMonths,
  monthGrid,
  monthOf,
  monthWithin,
  movedDay,
} from './month-grid';
import { NoticeBox, type NoticeLine } from './notice-box';
import { OptionCounter } from './option-counter';
import { PhraseBox, type PhraseMarked } from './phrase-box';
import { PlusButton } from './plus-button';
import { type SavedPill, SavedPills } from './saved-pills';
import { SmartCalendarToggle } from './smart-calendar-toggle';
import { today } from './today';
import { TOUCH_QUERY } from '../../shared/ui/screen-matches';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

interface DayView extends GridDay {
  readonly classes: string;
}

interface Glimpse {
  readonly month: string;
  readonly side: 'before' | 'after';
  readonly blanks: readonly undefined[];
  readonly days: readonly DayView[];
}

function moveOf(key: string): DayMove | null {
  switch (key) {
    case 'ArrowLeft':
      return { days: -1 };
    case 'ArrowRight':
      return { days: 1 };
    case 'ArrowUp':
      return { days: -7 };
    case 'ArrowDown':
      return { days: 7 };
    case 'PageUp':
      return { months: -1 };
    case 'PageDown':
      return { months: 1 };
    default:
      return null;
  }
}

/**
 * For a step of a `StepStack`: its stylesheet reaches into the step card's padding
 * (`calendar.$bleed`), and the stack takes a step's content out of the page once it has folded
 * away. The component is destroyed then: what must outlive it is the page's (the models).
 */
@Component({
  selector: 'app-wizard-dates',
  imports: [
    AskFirstButton,
    DayDrag,
    HoldRepeat,
    HoldRing,
    LongPress,
    NoticeBox,
    OptionCounter,
    PhraseBox,
    PlusButton,
    Grow,
    SavedPills,
    Swap,
    Unfold,
    SmartCalendarToggle,
    SideSlide,
    Switch,
    Tooltip,
    TranslocoPipe,
  ],
  styleUrl: './wizard-dates.scss',
  templateUrl: './wizard-dates.html',
  host: {
    '[class.touch]': 'touch',
    '(document:keydown.escape)': 'letGo()',
    '(document:click)': 'clicked($event)',
  },
})
export class WizardDates implements OnInit {
  readonly selection = model.required<DateSelection>();
  /** The month on screen, as `YYYY-MM`. */
  readonly month = model.required<string>();
  readonly phrase = model.required<string>();
  /**
   * Shown above the calendar: what the page gives, until a phrase's reading takes its place or the
   * cross, the trash or an undo empties it.
   */
  readonly notices = model<readonly NoticeLine[]>([]);
  /** The zone today is taken in and phrases are read in; the person's own without one. */
  readonly timeZone = input<string>();
  readonly backArrow = input(true);
  readonly finish = input<StepFinish | null>(null);
  readonly back = output();
  /** Only with some date marked. */
  readonly next = output();

  private readonly injector = inject(Injector);
  private readonly pageFocus = inject(PageFocus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly touch = window.matchMedia(TOUCH_QUERY).matches;
  private readonly transloco = inject(TranslocoService);
  protected readonly words: CalendarWords = calendarWords(this.transloco.getActiveLang());
  protected readonly asking = signal(false);
  protected readonly told = computed<readonly NoticeLine[] | null>(() =>
    !this.asking() && this.notices().length > 0 ? this.notices() : null,
  );
  private readonly asker = viewChild.required(SmartCalendarToggle);
  protected readonly box = viewChild(PhraseBox);
  private readonly toaster = inject(Toaster);
  private phraseDates: DateSelection | null = null;
  private withdrawUndo: () => void = () => undefined;
  private readonly firstDay = signal<string>(today());
  private readonly eligible = computed<DaySpan>(() => eligibleFrom(this.firstDay()));

  protected readonly held = signal<string | null>(null);
  /**
   * `dates`: what the drag is made over, whatever leaves the selection before the release: the
   * selection as it was when the drag began, or the dates "Deshacer" has put back since.
   */
  private readonly pointerDrag = signal<{ span: DayDragSpan; dates: DateSelection } | null>(null);
  private readonly dragging = computed<boolean>(() => this.pointerDrag() !== null);
  private readonly saving = computed<boolean>(() => this.finish()?.busy === true);
  /**
   * Meanwhile nothing on the step changes the dates, opens the smart calendar (in the tick's place)
   * or goes on, though a key or another finger may press: a drag's release is built on the dates of
   * its start, and the save has sent them already.
   */
  private readonly still = computed<boolean>(() => this.dragging() || this.saving());
  private readonly drag = computed<Drag | null>(() => {
    const pointer = this.pointerDrag();
    if (pointer) return dragDays(pointer.dates, pointer.span.from, pointer.span.to);
    const held = this.held();
    return held === null ? null : holdDay(this.selection(), held);
  });
  protected readonly making = computed<boolean>(() => this.drag() !== null);
  protected readonly backward = computed<boolean>(() => {
    const drag = this.drag();
    return drag !== null && drag.anchor !== drag.first;
  });

  protected readonly pills = computed<readonly DateRange[]>(
    () => this.selection().saved.filter((range) => touches(range, this.month())),
    {
      equal: (one, other) =>
        one.length === other.length && one.every((range) => other.includes(range)),
    },
  );
  protected readonly savedPills = computed<readonly SavedPill<DateRange>[]>(() =>
    this.pills().map((range) => ({
      item: range,
      removeTitle: this.transloco.translate('create.dates.remove'),
      removeName: this.transloco.translate('create.dates.removeRange', {
        start: this.words.dayOfMonth(range.start),
        end: this.words.dayOfMonth(range.end),
      }),
    })),
  );
  protected readonly pinned: WritableSignal<DateRange | null> = linkedSignal<
    readonly DateRange[],
    DateRange | null
  >({
    source: this.pills,
    computation: (pills, previous) => pills.find((range) => range === previous?.value) ?? null,
  });
  protected readonly previewed = signal<DateRange | null>(null);
  /**
   * `previewed` may name a pill that is gone: nothing tells that the mouse left a pill taken out of
   * the page.
   */
  private readonly viewed = computed<DateRange | null>(
    () => this.pinned() ?? this.pills().find((range) => range === this.previewed()) ?? null,
  );

  protected readonly grid = computed<MonthGrid>(() =>
    monthGrid(this.month(), this.eligible(), this.selection(), this.drag(), this.viewed()),
  );
  protected readonly blanks = computed<undefined[]>(() =>
    Array.from({ length: this.grid().leadingBlanks }),
  );
  protected readonly days = computed<readonly DayView[]>(() =>
    this.grid().days.map((day) => viewOf(day, this.lit())),
  );
  // Not the month: while it plays, a glide cuts what reaches below the calendar's card, needless
  // between months of as many weeks.
  protected readonly weeks = computed<number>(() =>
    Math.ceil((this.grid().leadingBlanks + this.grid().days.length) / 7),
  );

  /**
   * How far the finger sliding sideways has moved the days, in pixels; `null` while none slides.
   */
  protected readonly brought = signal<number | null>(null);
  protected readonly gliding = signal(false);
  protected readonly glideFrom = signal('0px');
  private slideFrom = 0;
  protected readonly sliding = computed<boolean>(() => this.brought() !== null || this.gliding());
  protected readonly glimpses = computed<readonly Glimpse[]>(() => {
    if (!this.sliding()) return [];
    const sides = [
      { side: 'before', month: addMonths(this.month(), -1) },
      { side: 'after', month: addMonths(this.month(), 1) },
    ] as const;
    return sides
      .filter(({ month }) => monthWithin(month, this.eligible()) === month)
      .map(({ side, month }) => {
        const grid = monthGrid(
          month,
          this.eligible(),
          this.selection(),
          this.drag(),
          this.viewed(),
        );
        return {
          month,
          side,
          blanks: Array.from({ length: grid.leadingBlanks }),
          days: grid.days.map((day) => viewOf(day, null)),
        };
      });
  });
  protected readonly atFirstMonth = computed<boolean>(
    () => this.month() <= monthOf(this.eligible().first),
  );
  protected readonly atLastMonth = computed<boolean>(
    () => this.month() >= monthOf(this.eligible().last),
  );
  protected readonly empty = computed<boolean>(
    () => !hasDates(this.drag()?.result ?? this.selection()),
  );
  /**
   * The arrow forward cannot go on: the smart calendar's box is open in its place, or no date is
   * marked.
   */
  readonly stopped = computed<boolean>(() => this.asking() || this.empty());

  protected readonly timesOffered = computed<boolean>(() => this.selection().singles.length > 0);
  protected readonly timed = computed<boolean>(() => this.selection().timed);

  protected readonly clearable = computed<boolean>(
    () => hasDates(this.selection()) || (this.asking() && this.phrase() !== ''),
  );
  protected readonly hovered = signal<string | null>(null);
  protected readonly lit = computed<DateRange | null>(() => {
    const hovered = this.hovered();
    if (hovered === null || this.drag() || holds(this.pinned(), hovered)) return null;
    return rangeOn(this.selection(), hovered) ?? null;
  });
  /**
   * The day the last drag was released on, until the mouse leaves it: no "+" shows under a mouse
   * still resting there.
   */
  private readonly rested = signal<string | null>(null);
  protected readonly offered = computed<DateRange | null>(() =>
    this.hovered() === this.rested() ? null : this.lit(),
  );
  /** Without a mouse: the "+" of every range are on show. */
  protected readonly adding: WritableSignal<boolean> = linkedSignal<readonly DateRange[], boolean>({
    // A computed, so that only a change of the ranges reaches the computation.
    source: computed<readonly DateRange[]>(() => this.selection().ranges),
    computation: () => false,
  });
  protected readonly savable = computed<boolean>(
    () => !this.making() && this.grid().days.some(({ range }) => range !== null),
  );
  protected readonly title = computed<string>(() => this.words.monthTitle(this.month()));

  protected readonly lastUsed = signal<string | null>(null);
  protected readonly tabStop = computed<string | null>(() => {
    const days = this.grid().days.filter(({ state }) => state !== 'off');
    const lastUsed = days.find(({ date }) => date === this.lastUsed());
    return (lastUsed ?? days[0])?.date ?? null;
  });
  protected readonly reachable = computed<DateRange | null>(
    () => this.grid().days.find(({ date }) => date === this.tabStop())?.range ?? null,
  );

  private justMade = false;

  private readonly dayButtons = viewChildren<ElementRef<HTMLButtonElement>>('dayButton');
  /**
   * Only while the day held is the day used last: with the focus on another day the tip is out of
   * its way.
   */
  protected readonly tipDay = computed<HTMLButtonElement | null>(() => {
    const held = this.held();
    return held === this.lastUsed() ? (this.dayButton(held)?.nativeElement ?? null) : null;
  });
  private readonly saveButtons = viewChildren<ElementRef<HTMLButtonElement>>('saveButton');
  private readonly monthGrid = viewChild.required<ElementRef<HTMLElement>>('monthGrid');
  private readonly strip = viewChild.required<ElementRef<HTMLElement>>('strip');
  private readonly plusButton = viewChild(PlusButton);

  constructor() {
    effect(() => {
      if (this.selection() !== this.phraseDates) this.withdrawUndo();
    });
    inject(DestroyRef).onDestroy(() => {
      this.withdrawUndo();
    });
  }

  ngOnInit(): void {
    this.rereadToday();
  }

  /**
   * On a day of the pinned view the click only lets the view go, once it reaches the document
   * (`clicked`).
   */
  protected press(date: string): void {
    if (this.still() || holds(this.pinned(), date)) return;
    this.rereadToday();
    // The day was drawn before midnight: it is yesterday now.
    if (date < this.firstDay()) return;
    const held = this.held();
    if (held !== null) {
      this.choose(held, date);
      return;
    }
    this.selection.update((selection) => pressDay(selection, date));
  }

  protected hold(date: string): void {
    if (this.still()) return;
    this.pinned.set(null);
    this.adding.set(false);
    this.rereadToday();
    if (date >= this.firstDay() && holdDay(this.selection(), date)) this.held.set(date);
  }

  protected dragged(span: DayDragSpan | null): void {
    // A press made before the box opened may become a drag under it.
    if (this.saving() || this.asking()) return;
    this.held.set(null);
    this.pinned.set(null);
    this.adding.set(false);
    this.pointerDrag.update((drag) => span && { span, dates: drag?.dates ?? this.selection() });
  }

  protected dropped(drop: DayDrop): void {
    const drag = this.drag();
    this.pointerDrag.set(null);
    this.rereadToday();
    this.rested.set(drop.onDay ? drop.to : null);
    const first = this.firstDay();
    // Yesterday by now: the day pressed, or the first day of a range dragged by its end.
    if (!drag || drop.from < first || drag.first < first) return;
    this.made(drag, withoutDatesBefore(drag.result, first));
  }

  protected over(event: PointerEvent, date: string): void {
    if (event.pointerType === 'touch') return;
    this.hovered.set(date);
    if (date !== this.rested()) this.rested.set(null);
  }

  protected left(): void {
    this.hovered.set(null);
    this.rested.set(null);
  }

  protected save(range: DateRange, day: string): void {
    if (this.still()) return;
    this.rereadToday();
    this.selection.update((selection) => saveRange(selection, range));
    this.focusDay(day);
    // Fading behind the saved range's, the band of the marks would be cut into its days.
    afterNextRender(
      () => {
        const days = this.dayButtons().map(({ nativeElement }) => nativeElement);
        endFades(days.filter(({ dataset }) => holds(range, dataset['date'] ?? '')));
      },
      { injector: this.injector },
    );
  }

  protected remove(range: DateRange): void {
    if (this.still()) return;
    this.rereadToday();
    this.selection.update((selection) => removeSaved(selection, range));
    // The pills pass the focus on among themselves; with none left on screen it goes to the
    // calendar.
    if (this.pills().length > 0) return;
    this.focusOnceDrawn(() => this.dayButtons().find(inTabOrder));
  }

  protected setTimed(timed: boolean): void {
    if (this.still()) return;
    this.selection.update((selection) => withTimesAsked(selection, timed));
  }

  protected clear(): void {
    if (this.still()) return;
    this.rereadToday();
    this.held.set(null);
    this.notices.set([]);
    this.selection.update(withoutDates);
    const box = this.box();
    if (box !== undefined) {
      box.clear();
      return;
    }
    this.phrase.set('');
    this.focusOnceDrawn(() => this.dayButtons().find(inTabOrder));
  }

  protected toggleSaves(): void {
    if (this.adding()) {
      this.letGo();
      return;
    }
    this.adding.set(true);
    this.focusOnceDrawn(() => this.saveButtons()[0]);
  }

  protected letGo(): void {
    this.held.set(null);
    this.pinned.set(null);
    if (!this.adding()) return;
    this.adding.set(false);
    this.focusOnceDrawn(() => this.plusButton()?.button());
  }

  protected clicked(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    // The pills pin and unpin by themselves, and the month arrows keep the view.
    const keeps = this.justMade || target?.closest('app-saved-pills button, .month-arrow');
    if (!keeps) this.pinned.set(null);
    // A "+" saves, which hides them all, and the button shows and hides them itself.
    if (!target?.closest('.save, app-plus-button')) this.adding.set(false);
  }

  protected slide(by: number): void {
    if (this.brought() === null) this.slideFrom = this.gliding() ? this.shownAt() : 0;
    this.gliding.set(false);
    this.brought.set(this.within(this.slideFrom + by));
  }

  protected settle({ by, flung }: SlideEnd): void {
    const from = this.brought() ?? 0;
    // By the finger's own way, wherever the days were when its slide began.
    const way = turnOf(this.within(by), flung, this.monthBox().width / 4);
    // Measured before the month changes: the month beside, on its way, is where it was.
    const stride = way === 0 ? 0 : this.strideTo(way);
    this.brought.set(null);
    if (way !== 0) this.page(way);
    const glide = from + way * stride;
    this.glideFrom.set(`${String(glide)}px`);
    this.gliding.set(glide !== 0 && !window.matchMedia(REDUCED_MOTION_QUERY).matches);
  }

  protected glided(event: Event): void {
    if (event.target === event.currentTarget) this.gliding.set(false);
  }

  /**
   * How far from their place the days are drawn now, partly through a glide: the animation's own
   * value.
   */
  private shownAt(): number {
    const shown = Number.parseFloat(getComputedStyle(this.strip().nativeElement).translate);
    return Number.isNaN(shown) ? 0 : shown;
  }

  private within(by: number): number {
    const width = this.monthBox().width;
    const backward = this.atFirstMonth() ? 0 : width;
    const forward = this.atLastMonth() ? 0 : width;
    return Math.min(Math.max(by, -forward), backward);
  }

  private strideTo(way: -1 | 1): number {
    const beside = this.host.querySelector(way > 0 ? '.glimpse.after' : '.glimpse.before');
    if (!beside) return 0;
    return Math.abs(beside.getBoundingClientRect().left - this.monthBox().left);
  }

  private monthBox(): DOMRect {
    return this.monthGrid().nativeElement.getBoundingClientRect();
  }

  protected page(months: -1 | 1): void {
    // From the month on screen, also when today's month has changed under it.
    const wanted = addMonths(this.month(), months);
    this.rereadToday();
    this.month.set(monthWithin(wanted, this.eligible()));
  }

  protected keyed(event: KeyboardEvent, date: string): void {
    this.rereadToday();
    const move = moveOf(event.key);
    if (!move) return;
    event.preventDefault();
    // A held key repeats before the focus has moved: each press goes on from the last one's day.
    const target = movedDay(this.lastUsed() ?? date, move, this.eligible());
    this.month.set(monthOf(target));
    this.focusDay(target);
  }

  private focusDay(date: string): void {
    this.lastUsed.set(date);
    this.focusOnceDrawn(() => this.dayButton(date));
  }

  private dayButton(date: string | null): ElementRef<HTMLButtonElement> | undefined {
    return this.dayButtons().find(({ nativeElement }) => nativeElement.dataset['date'] === date);
  }

  private focusOnceDrawn(find: () => ElementRef<HTMLButtonElement> | undefined): void {
    afterNextRender(() => find()?.nativeElement.focus(), { injector: this.injector });
  }

  protected ask(asking: boolean): void {
    if (this.still()) return;
    this.held.set(null);
    this.asking.set(asking);
  }

  protected closeBox(): void {
    this.ask(false);
    this.asker().focus();
  }

  protected closeNotice(): void {
    this.notices.set([]);
    this.focusOnceDrawn(() => this.dayButtons().find(inTabOrder));
  }

  protected marked({ selection, lines }: PhraseMarked): void {
    const before = this.selection();
    const month = this.month();
    this.selection.set(selection);
    const first = firstMarked(selection);
    if (first !== undefined) this.month.set(monthOf(first));
    this.notices.set(lines);
    this.asking.set(false);
    afterNextRender(
      () => {
        // Not when the person moved the focus while the phrase was read.
        this.pageFocus.moveTo(this.dayButtons().find(inTabOrder)?.nativeElement);
      },
      { injector: this.injector },
    );
    // Each date, range and saved range is one, whatever its times.
    const count = before.singles.length + before.ranges.length + before.saved.length;
    if (count === 0) return;
    this.phraseDates = selection;
    this.withdrawUndo = this.toaster.offer(
      count === 1
        ? this.transloco.translate('create.phrase.replacedOne')
        : this.transloco.translate('create.phrase.replaced', { count }),
      {
        label: this.transloco.translate('create.phrase.undo'),
        run: () => {
          this.undo(before, month);
        },
      },
    );
  }

  private undo(dates: DateSelection, month: string): void {
    this.held.set(null);
    // The message is gone once pressed: a drag under way goes on over the dates put back, or its
    // release would take them away.
    this.pointerDrag.update((drag) => drag && { ...drag, dates });
    this.selection.set(dates);
    this.month.set(month);
    this.notices.set([]);
    this.asking.set(false);
    this.rereadToday();
    this.focusOnceDrawn(() => this.dayButtons().find(inTabOrder));
  }

  /**
   * What a press on the arrow forward does, for another way on that the page offers: nothing during
   * a drag or the save, while the smart calendar's box is open or with no date marked; a day held
   * is taken.
   */
  goOn(): void {
    if (this.still() || this.asking()) return;
    this.rereadToday();
    // A day still held is taken as when it is pressed again.
    const held = this.held();
    if (held !== null) this.choose(held, held);
    if (this.empty()) return;
    // Going on takes the phrase's dates as they are.
    this.withdrawUndo();
    this.next.emit();
  }

  private choose(held: string, last: string): void {
    const drag = dragDays(this.selection(), held, last);
    this.held.set(null);
    if (drag) this.made(drag, drag.result);
  }

  private made(drag: Drag, dates: DateSelection): void {
    this.selection.set(dates);
    this.pinned.set(drag.alreadySaved);
    // The click of the press that made the range comes in the same task; a later one is not it.
    this.justMade = true;
    setTimeout(() => (this.justMade = false));
  }

  /**
   * Called on every use: after midnight today is another day, and the dates before it go, as does a
   * day held before it or on a range that began before it.
   */
  private rereadToday(): void {
    const first = today(this.timeZone());
    this.firstDay.set(first);
    const held = this.held();
    if (held !== null && (rangeOn(this.selection(), held)?.start ?? held) < first) {
      this.held.set(null);
    }
    this.selection.update((selection) => withoutDatesBefore(selection, first));
    this.month.update((month) => monthWithin(month, this.eligible()));
  }
}

/** `1` turns to the next month, `-1` to the previous, `0` back to the month the slide began on. */
function turnOf(by: number, flung: -1 | 0 | 1, quarter: number): -1 | 0 | 1 {
  if (flung !== 0) return Math.sign(by) === flung ? (-flung as -1 | 1) : 0;
  if (Math.abs(by) <= quarter) return 0;
  return by < 0 ? 1 : -1;
}

function viewOf(day: GridDay, lit: DateRange | null): DayView {
  const classes: Record<string, boolean | undefined> = {
    off: day.state === 'off',
    marked: day.state === 'single' || day.state === 'range',
    'joins-previous': day.joinsPrevious,
    'joins-next': day.joinsNext,
    'cut-before': day.cutBefore,
    'cut-after': day.cutAfter,
    middle: day.middle,
    lit: day.range !== null && day.range === lit,
    'drag-anchor': day.drag === 'anchor',
    'drag-way': day.drag === 'way',
    'drag-reached': day.drag === 'reached',
    saved: day.saved !== null,
    'saved-before': day.saved?.before,
    'saved-after': day.saved?.after,
    viewed: day.viewed !== null,
    'viewed-before': day.viewed?.before,
    'viewed-after': day.viewed?.after,
  };
  const names = Object.keys(classes).filter((name) => classes[name] === true);
  return { ...day, classes: names.join(' ') };
}

function touches(range: DateRange, month: string): boolean {
  return monthOf(range.start) <= month && month <= monthOf(range.end);
}

function holds(range: DateRange | null, date: string): boolean {
  return range !== null && range.start <= date && date <= range.end;
}

function inTabOrder({ nativeElement }: ElementRef<HTMLButtonElement>): boolean {
  return nativeElement.tabIndex === 0;
}

function eligibleFrom(first: string): DaySpan {
  return { first, last: latestOptionDate(first) };
}
