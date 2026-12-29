import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  type WritableSignal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Option } from '@qando/contracts';
import type { VoteState } from '@qando/domain';
import { type CalendarWords, calendarWords } from '../../shared/ui/calendar-words';
import { chipLabel, DateChip } from '../../shared/ui/date-chip';
import type { Shape } from '../../shared/ui/day-shape';
import { Dialog } from '../../shared/ui/dialog';
import { LongPress } from '../../shared/ui/long-press';
import { Grow, Unfold } from '../../shared/ui/motion';
import { StepPager } from '../../shared/ui/step-pager';
import { Tooltip } from '../../shared/ui/tooltip';
import { type Answers, dayState, dayToggled, toggled, withPreferred } from './answers';
import {
  type CalendarDay,
  type CalendarMonth,
  type DateChoice,
  type DayGrid,
  type Overlap,
  calendarMonths,
  shapeIn,
  stripOf,
} from './calendar-months';
import { type HourPreview, hourPreview } from './hour-preview';

const TOUCH_QUERY = '(pointer: coarse)';
/** The tablet breakpoint, `$tablet` of `_breakpoints.scss`. */
const WIDE_QUERY = '(min-width: 650px)';

const STATES: readonly VoteState[] = ['available', 'preferred', 'unavailable'];
// With times the preferred answer is given to a time, in step 3.
const DAY_STATES: readonly VoteState[] = ['available', 'unavailable'];

let nextHintId = 0;

interface Previewed {
  readonly anchor: HTMLElement;
  readonly optionIds: readonly string[];
}

interface Opened {
  readonly overlap: Overlap;
  readonly strip: DayGrid;
}

@Component({
  selector: 'app-vote-days',
  imports: [
    DateChip,
    Dialog,
    Grow,
    LongPress,
    NgTemplateOutlet,
    StepPager,
    Tooltip,
    TranslocoPipe,
    Unfold,
  ],
  styleUrl: './vote-days.scss',
  templateUrl: './vote-days.html',
  host: {
    '[class.with-times]': 'withTimes()',
    '(document:keydown.escape)': 'previewed.set(null)',
    '(pointerdown)': 'lastPointer = $event.pointerType',
    '(document:pointerdown)': 'previewed.set(null); keyboardLast = false',
    '(document:keydown)': 'keyboardLast = true',
  },
})
export class VoteDays {
  readonly options = input.required<readonly Option[]>();
  readonly answers = model.required<Answers>();
  readonly optionsChanged = input(false);
  /** The catalogue's key of what the arrow back says to a screen reader. */
  readonly backLabel = input('vote.days.back');
  readonly back = output();
  readonly done = output();
  readonly toTimes = output();

  private readonly locale = inject(TranslocoService).getActiveLang();

  protected readonly touch = window.matchMedia(TOUCH_QUERY).matches;
  protected readonly withTimes = computed(() => this.options().some(({ time }) => time !== null));
  protected readonly states = computed(() => (this.withTimes() ? DAY_STATES : STATES));
  protected readonly instructions = computed(() => {
    if (this.withTimes()) {
      return this.touch
        ? 'vote.days.instructionsWithTimesTouch'
        : 'vote.days.instructionsWithTimesMouse';
    }
    return this.touch ? 'vote.days.instructionsTouch' : 'vote.days.instructionsMouse';
  });
  protected readonly chipsHeader = this.touch
    ? 'vote.days.overlapsTouch'
    : 'vote.days.overlapsMouse';
  protected readonly keyboardHint = computed(() =>
    this.withTimes() ? 'vote.days.keyboardHintWithTimes' : 'vote.days.keyboardHint',
  );
  protected readonly goesToTimes = computed(
    () => this.withTimes() && this.options().some(({ id }) => this.answers()[id] !== 'unavailable'),
  );
  protected readonly hintId = `vote-days-hint-${String((nextHintId += 1))}`;
  protected readonly previewId = `vote-days-preview-${String(nextHintId)}`;
  protected readonly words: CalendarWords = calendarWords(this.locale);
  /** How the last pointer touched the calendar: a double tap is not a double-click. */
  protected lastPointer = '';
  /** The page was last used with keys, not a pointer: a focus then comes from the keyboard. */
  protected keyboardLast = false;

  protected readonly months = computed(() => calendarMonths(this.options()));
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly pageCount = computed<number>(() => this.months().length);
  protected readonly page: WritableSignal<number> = linkedSignal<readonly Option[], number>({
    source: this.options,
    computation: () => 0,
  });
  protected readonly previewed = signal<Previewed | null>(null);
  protected readonly preview = computed<HourPreview>(() => {
    const ids = new Set(this.previewed()?.optionIds);
    return hourPreview(this.options().flatMap(({ id, time }) => (ids.has(id) ? [time] : [])));
  });
  /** The option under the mouse: all of its days lift together. */
  protected readonly hovered = signal<string | null>(null);
  protected readonly month = computed(() => this.months()[this.page()]);
  /** The chip whose days are painted in its answer over their outline. */
  protected readonly painted = signal<DateChoice | null>(null);
  protected readonly paintShape = computed<ReadonlyMap<string, Shape>>(() => {
    const [month, painted] = [this.month(), this.painted()];
    return month && painted ? shapeIn(month, painted) : new Map<string, Shape>();
  });
  protected readonly liftedChips = signal<readonly DateChoice[]>([]);
  private readonly wide = signal(window.matchMedia(WIDE_QUERY).matches);
  protected readonly phone = computed(() => !this.wide());
  protected readonly chips = computed<readonly DateChoice[] | null>(() => {
    const chips = this.month()?.chips ?? [];
    return chips.length > 0 && !this.phone() ? chips : null;
  });
  protected readonly opened = signal<Opened | null>(null);
  /**
   * A list of at most one, so that `@for` builds a new dialog for each opening: one opened again
   * before the page removed the one just closed (back, then a tap at once) is left alone by the old
   * one's late `close`.
   */
  protected readonly openings = computed<readonly Opened[]>(() => {
    const opened = this.opened();
    return opened === null ? [] : [opened];
  });
  /** The chip last answered in the modal, painted in its strip. */
  protected readonly stripPainted = signal<DateChoice | null>(null);
  protected readonly stripPaint = computed<ReadonlyMap<string, Shape>>(() => {
    const [opened, painted] = [this.opened(), this.stripPainted()];
    return opened && painted ? shapeIn(opened.strip, painted) : new Map<string, Shape>();
  });

  constructor() {
    const query = window.matchMedia(WIDE_QUERY);
    // A screen turned wide shows the chips below the calendar: the modal has no place there.
    const changed = (event: MediaQueryListEvent): void => {
      this.wide.set(event.matches);
      this.close();
    };
    query.addEventListener('change', changed);
    inject(DestroyRef).onDestroy(() => {
      query.removeEventListener('change', changed);
    });
  }

  protected blanksOf(month: CalendarMonth): undefined[] {
    return Array.from({ length: month.leadingBlanks });
  }

  // What the calendar's glide is given, not the month: while it plays, a glide cuts what reaches
  // below the calendar's card, needless between months of as many weeks.
  protected weeksOf(month: CalendarMonth): number {
    return Math.ceil((month.leadingBlanks + month.days.length) / 7);
  }

  /**
   * "Mar 7 – Vie 10, martes, 7 de julio – viernes, 10 de julio": a chip as it is read out, what it
   * shows first (WCAG 2.5.3), then its dates in full.
   */
  protected chipName(chip: DateChoice): string {
    const ends = chip.start === chip.end ? [chip.start] : [chip.start, chip.end];
    const dates = ends.map((date) => this.words.dayName(date)).join(' – ');
    return `${chipLabel(chip.start, chip.end, this.locale)}, ${dates}`;
  }

  protected outlineState(overlaps: readonly DateChoice[]): VoteState {
    const states = overlaps.map(({ optionIds }) => this.stateOf(optionIds));
    if (states.includes('preferred')) return 'preferred';
    return states.every((state) => state === 'unavailable') ? 'unavailable' : 'available';
  }

  protected open(day: CalendarDay): void {
    if (!day.overlap) return;
    this.opened.set({ overlap: day.overlap, strip: stripOf(day.overlap) });
    this.stripPainted.set(null);
  }

  protected closed(opening: Opened): void {
    if (this.opened() === opening) this.close();
  }

  protected close(): void {
    this.opened.set(null);
    this.previewed.set(null);
  }

  private paintInStrip(chip: DateChoice): void {
    this.stripPainted.set(chip);
  }

  protected chipTapped(chip: DateChoice): void {
    this.toggle(chip.optionIds);
    this.paintInStrip(chip);
  }

  protected chipPressed(anchor: HTMLElement, chip: DateChoice): void {
    this.pressed(anchor, chip.optionIds);
    this.paintInStrip(chip);
  }

  protected chipPreferred(chip: DateChoice): void {
    this.prefer(chip.optionIds);
    this.paintInStrip(chip);
  }

  /** Only the mouse: a finger's tap enters and leaves too. */
  protected chipEntered(event: PointerEvent, chip: DateChoice): void {
    if (event.pointerType !== 'mouse') return;
    this.painted.set(chip);
    this.pointerEntered(event, chip.optionIds);
  }

  protected chipLeft(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.painted.set(null);
    this.pointerLeft(event);
  }

  protected chipFocused(chip: DateChoice): void {
    if (this.keyboardLast) this.painted.set(chip);
  }

  protected chipBlurred(chip: DateChoice): void {
    if (this.painted() === chip) this.painted.set(null);
  }

  protected outlinedEntered(event: PointerEvent, overlaps: readonly DateChoice[]): void {
    if (event.pointerType === 'mouse') this.liftedChips.set(overlaps);
  }

  /** Without times a day or a chip has one option: the first. */
  protected stateOf(optionIds: readonly string[]): VoteState | undefined {
    const [first = ''] = optionIds;
    return this.withTimes() ? dayState(this.answers(), optionIds) : this.answers()[first];
  }

  protected toggle(optionIds: readonly string[]): void {
    this.previewed.set(null);
    const [first = ''] = optionIds;
    this.answers.update((answers) =>
      this.withTimes() ? dayToggled(answers, optionIds) : toggled(answers, first),
    );
  }

  protected pressed(anchor: HTMLElement, optionIds: readonly string[]): void {
    if (this.withTimes()) this.showPreview(anchor, optionIds);
    else this.prefer(optionIds);
  }

  protected prefer(optionIds: readonly string[]): void {
    const [first = ''] = optionIds;
    if (!this.withTimes()) this.answers.update((answers) => withPreferred(answers, first));
  }

  protected pointerEntered(event: PointerEvent, optionIds: readonly string[]): void {
    if (event.pointerType === 'mouse' && event.currentTarget instanceof HTMLElement) {
      this.showPreview(event.currentTarget, optionIds);
    }
  }

  /**
   * The mouse may go from the day to its preview and back, to rest on the preview and read it. A
   * finger leaves as it lifts: its preview stays until the next touch.
   */
  protected pointerLeft(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    const into = event.relatedTarget;
    const anchor = this.previewed()?.anchor;
    const stays =
      into instanceof Node &&
      (into === anchor || (into instanceof Element && into.closest('[role="tooltip"]') !== null));
    if (!stays) this.previewed.set(null);
  }

  private showPreview(anchor: HTMLElement, optionIds: readonly string[]): void {
    if (this.withTimes() && this.stateOf(optionIds) !== 'unavailable') {
      this.previewed.set({ anchor, optionIds });
    }
  }

  protected goOn(): void {
    if (this.goesToTimes()) this.toTimes.emit();
    else this.done.emit();
  }
}
