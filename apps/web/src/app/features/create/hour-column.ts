import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  Injector,
  type Signal,
  type WritableSignal,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  linkedSignal,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { endFades } from '../../shared/ui/end-fades';
import { HoldRepeat } from '../../shared/ui/hold-repeat';
import { HoldRing } from '../../shared/ui/hold-ring';
import { LongPress } from '../../shared/ui/long-press';
import { Grow } from '../../shared/ui/motion';
import { ScrollFold } from '../../shared/ui/scroll-fold';
import { Tooltip } from '../../shared/ui/tooltip';
import { AskFirstButton } from '../../shared/ui/ask-first-button';
import {
  type DayTime,
  type DayTimes,
  type HourDrag,
  type HourMark,
  NO_TIMES,
  type SavedEdit,
  dragHours,
  endEdit,
  markAt,
  pressHour,
  removeSavedTime,
  saveTime,
  savedLike,
  shiftEdited,
  shiftQuarter,
  timesOf,
} from './day-times';
import { RowDrag, type RowDragSpan } from './row-drag';
import { type SavedPill, SavedPills } from './saved-pills';

interface HourRow {
  readonly hour: number;
  readonly part: HourMark['part'];
  /**
   * The marked time it is of; `null` for a free hour, under the saved time being edited and on the
   * hours of a range being made.
   */
  readonly time: DayTime | null;
  readonly classes: string;
  readonly minutes: string;
  readonly label: string;
  readonly range: { readonly start: string; readonly end: string } | null;
  readonly marked: boolean;
  readonly moves: boolean;
  readonly atFirstQuarter: boolean;
  readonly atLastQuarter: boolean;
  readonly savable: boolean;
  readonly offered: boolean;
  readonly reachable: boolean;
  /** How many hours the frame of the saved time under the mouse takes from this one; 0 for none. */
  readonly framed: number;
}

interface TimePill extends SavedPill<DayTime> {
  readonly ends: readonly { readonly hour: string; readonly minutes: string }[];
  readonly heard: string;
}

/** The height of the trash's place under the column, as its stylesheet draws it: the trash's. */
const PLACE_PX = 40;

/** The page names the day: `role="group"` and a label on the host. */
@Component({
  selector: 'app-hour-column',
  imports: [
    AskFirstButton,
    Grow,
    HoldRepeat,
    HoldRing,
    LongPress,
    RowDrag,
    SavedPills,
    ScrollFold,
    Tooltip,
    TranslocoPipe,
  ],
  templateUrl: './hour-column.html',
  styleUrl: './hour-column.scss',
  host: {
    '[class.saving]': 'saving()',
    '[class.kept]': 'kept()',
    '[class.quiet]': 'quiet()',
    '(document:pointerdown)': 'pressed($event)',
    '(document:pointerup)': 'pressElsewhere.set(false)',
    '(focusout)': 'left($event)',
    // Escape undoes the edit: ending it would save it.
    '(document:keydown.escape)': 'edit.set(null)',
  },
})
export class HourColumn {
  readonly times = model.required<DayTimes>();
  /**
   * Whether the event takes no more options: then nothing that would add one is marked, moved
   * nor saved from an edit. The page gives the question, and the column asks it at each change:
   * the answer told before a press would be an old one once the edit that press ends is an
   * option more, or once another column has taken the last one and the page is not drawn again
   * yet.
   */
  readonly full = input.required<Signal<boolean>>();
  /** The most the list may measure, in pixels; `null` sets no limit. */
  readonly room = input<number | null>(null);
  /**
   * The trash's place is kept whatever the room: for a page that measures the room with the place
   * in it, where a place kept by the room would change the room it is kept by.
   */
  readonly keepsPlace = input(false);
  readonly touch = input(false);
  /** Any value: another one tells that `room` may change, for the column to glide to it. */
  readonly roomChange = input<unknown>(null);
  /** The "+" of every marked time is shown. */
  readonly saving = input(false);
  /** A saved time of another column of the page is being edited. */
  readonly elsewhere = input(false);
  readonly editingSaved = output<boolean>();

  protected readonly shown = 9;
  protected readonly least = 4;
  /** Read once, as the column is made: it never follows the times after that. */
  protected readonly opening = computed<number>(() =>
    untracked(() => {
      const [first] = timesOf(this.times());
      if (!first) return 9;
      return Number((first.kind === 'single' ? first.at : first.start).slice(0, 2));
    }),
  );

  protected readonly tabStop: WritableSignal<number> = linkedSignal<number>(() => this.opening());
  /** The hour held with the keyboard as an end of a range whose other end is not chosen yet. */
  protected readonly held = signal<number | null>(null);
  /** The list has scrolled since the hour was held: the tip no longer points at it. */
  protected readonly tipLost = signal(false);
  private readonly drag = signal<RowDragSpan | null>(null);

  private readonly drawing = computed<HourDrag | null>(() => {
    const held = this.held();
    const span = this.drag() ?? (held === null ? null : { from: held, to: this.tabStop() });
    return span && dragHours(this.times(), span.from, span.to, this.isFull());
  });

  /**
   * Until the range is made or let go, what is on screen is not the day's times yet: none of them
   * is pressed or moved.
   */
  private readonly making = computed<boolean>(() => this.drag() !== null || this.held() !== null);

  protected readonly edit = signal<SavedEdit | null>(null);
  protected readonly editing = computed<SavedEdit | null>(() => {
    const edit = this.edit();
    return edit && this.times().saved.includes(edit.saved) ? edit : null;
  });
  protected readonly previewed = signal<DayTime | null>(null);
  /** A pill that goes from under the mouse tells nothing of the mouse leaving. */
  private readonly viewed = computed<DayTime | null>(
    () => this.times().saved.find((time) => time === this.previewed()) ?? null,
  );
  private readonly inEditing = computed<boolean>(() => this.editing() !== null);

  private readonly hovered = signal<number | null>(null);
  /** The hour the mouse was on when `change` last set the times, until it leaves it. */
  private readonly rested = signal<number | null>(null);
  private pressedHere = false;
  /**
   * The mouse came to the hour with a button pressed off the column, as for a drag of another
   * column, which nothing here answers; until it is released anywhere.
   */
  protected readonly pressElsewhere = signal(false);
  /** The hours under the mouse neither light nor take the tint. */
  protected readonly quiet = computed(() => this.pressElsewhere() || this.making());
  private readonly lit = computed<DayTime | null>(() => {
    const hovered = this.hovered();
    const edit = this.editing();
    if (hovered === null || this.quiet() || (edit && markAt([edit.now], hovered).time)) {
      return null;
    }
    return markAt(this.times().marked, hovered).time;
  });
  private readonly offered = computed<DayTime | null>(() =>
    this.hovered() === this.rested() ? null : this.lit(),
  );

  protected readonly rows = computed<readonly HourRow[]>(() => {
    const drawing = this.drawing();
    const making = this.making();
    const day = this.times();
    const full = this.isFull();
    const edit = this.editing();
    const times = (drawing?.times ?? day).marked;
    // No "+" while what is on screen is not the day's marked times.
    const saves = !making && edit === null;
    const offered = this.offered();
    const lit = this.lit();
    const showAll = this.saving();
    const reachable = markAt(day.marked, this.tabStop()).time;
    const framed = edit || this.elsewhere() ? [] : hoursOf(this.viewed());
    const editedAt = (hour: number): HourMark => markAt(edit ? [edit.now] : [], hour);
    const savedAt = (hour: number): readonly HourMark['part'][] =>
      editedAt(hour).part === 'free' && markAt(times, hour).part === 'free'
        ? day.saved.map((each) => markAt([each], hour).part)
        : [];
    return Array.from({ length: 24 }, (_, hour): HourRow => {
      const framedHere = framed[0] === hour ? framed.length : 0;
      const dragged = drawing && dragPartOf(drawing, hour);
      if (dragged) return draggedRow(hour, dragged, markAt(day.marked, hour), drawing, framedHere);
      const edited = editedAt(hour);
      const own = edit !== null && edited.part !== 'free';
      const { part, time, minutes } = own ? edited : markAt(times, hour);
      const markedTime = own ? null : time;
      // A time at its stop is not moved: the same list, or the same edit, comes back.
      const stops = (by: -1 | 1): boolean =>
        edit && own
          ? shiftEdited(day, edit, hour, by, full) === edit
          : making || shiftQuarter(day, hour, by, full) === day;
      return {
        hour,
        part,
        time: markedTime,
        classes:
          classesOf(
            part,
            own,
            savedAt(hour),
            savedAt(hour + 1).some((each) => each !== 'free'),
          ) + (markedTime !== null && markedTime === lit ? ' lit' : ''),
        minutes: part === 'between' ? '' : minutes,
        label: `${String(hour)}${minutes}`,
        range: time?.kind === 'range' ? { start: read(time.start), end: read(time.end) } : null,
        marked: part !== 'free' && !own,
        moves: part !== 'free' && part !== 'between',
        atFirstQuarter: stops(-1),
        atLastQuarter: stops(1),
        savable: saves && (part === 'single' || part === 'end'),
        offered: markedTime !== null && (showAll || markedTime === offered),
        reachable: markedTime !== null && markedTime === reachable,
        framed: framedHere,
      };
    });
  });

  protected readonly empty = computed<boolean>(
    () =>
      this.times().saved.length === 0 &&
      (this.drawing()?.times ?? this.times()).marked.length === 0,
  );

  /**
   * Without `keepsPlace`, the trash's place is kept, with no trash in it yet, where it costs the
   * list no hour, so that nothing under the columns moves when the first time is marked. The page
   * leaves the place out of the room it measures, so keeping it never changes the room, and reads
   * the host's class `kept` to bring what goes under the columns right under the place.
   */
  protected readonly kept = computed<boolean>(() => {
    if (this.keepsPlace()) return true;
    const spare = this.scroller().spare();
    return spare === null || spare >= PLACE_PX;
  });

  protected readonly clearable = computed<boolean>(
    () => this.times().marked.length > 0 || this.times().saved.length > 0,
  );

  private readonly transloco = inject(TranslocoService);
  // Apart: a mark alone, which changes `times` too, gives `grows` no other value.
  private readonly saved = computed(() => this.times().saved);
  protected readonly grows = computed(() => ({ saved: this.saved(), room: this.roomChange() }));
  protected readonly pills = computed<readonly TimePill[]>(() => {
    const edit = this.editing();
    return this.times().saved.map((saved) => {
      const time = saved === edit?.saved ? edit.now : saved;
      const ends = (time.kind === 'single' ? [time.at] : [time.start, time.end]).map(read);
      const [start = '', end = start] = ends;
      const kind = time.kind === 'single' ? '' : 'Range';
      return {
        item: saved,
        ends: ends.map((each) => ({ hour: each.slice(0, -3), minutes: each.slice(-3) })),
        heard:
          time.kind === 'single'
            ? start
            : this.transloco.translate('create.times.savedRange', { start, end }),
        removeTitle: this.transloco.translate(`create.times.remove${kind}Title`),
        removeName: this.transloco.translate(`create.times.remove${kind}Name`, {
          time: start,
          start,
          end,
        }),
      };
    });
  });

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly scroller = viewChild.required(ScrollFold);
  /** The pills of the saved times: there whenever one of them is pressed. */
  private readonly savedPills = viewChild.required<SavedPills<DayTime>>(SavedPills);
  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('time');
  private readonly rests = viewChildren(LongPress);

  constructor() {
    // Heard on its way down, before what was pressed hears it: by then the edit has ended, so
    // what the press does counts the day as the edit left it, and is not undone by its end.
    const clicked = (event: Event): void => {
      this.clicked(event);
    };
    const page = inject(DOCUMENT);
    page.addEventListener('click', clicked, { capture: true });
    inject(DestroyRef).onDestroy(() => {
      page.removeEventListener('click', clicked, { capture: true });
    });

    // The page hears each turn once: an edit that goes from one pill to another is still one.
    let told = false;
    effect(() => {
      const editing = this.inEditing();
      if (editing === told) return;
      told = editing;
      this.editingSaved.emit(editing);
    });
  }

  protected readonly tipHour = computed<HTMLButtonElement | null>(() => {
    const held = this.held();
    if (held === null || held !== this.tabStop() || this.tipLost()) return null;
    return this.buttons()[held]?.nativeElement ?? null;
  });

  /**
   * The ring closes over the whole page, since the list and the window on the columns cut what
   * leaves them. A drag from an hour between the ends of a range draws nothing, and it has no ring.
   */
  protected readonly ring = computed<HTMLElement | null>(() => {
    const hour = this.rests().findIndex((rest) => rest.holding());
    const row = this.buttons()[hour]?.nativeElement.parentElement;
    if (!row || this.rows()[hour]?.part === 'between') return null;
    return row;
  });

  protected press(hour: number): void {
    if (this.inEdit(hour)) return;
    this.endEditing();
    const held = this.held();
    if (held !== null) this.make({ from: held, to: hour });
    else if (!this.making()) this.change(pressHour(this.times(), hour, this.isFull()));
  }

  protected move(hour: number, by: -1 | 1): void {
    const edit = this.editing();
    if (edit && this.inEdit(hour)) {
      this.edit.set(shiftEdited(this.times(), edit, hour, by, this.isFull()));
      return;
    }
    this.endEditing();
    if (!this.making()) this.change(shiftQuarter(this.times(), hour, by, this.isFull()));
  }

  protected hold(hour: number): void {
    if (this.making() || this.inEdit(hour)) return;
    this.endEditing();
    if (markAt(this.times().marked, hour).part === 'between') return;
    this.tipLost.set(false);
    this.held.set(hour);
  }

  protected dragged(span: RowDragSpan | null): void {
    this.held.set(null);
    const drawn = span && !this.inEdit(span.from) ? span : null;
    if (drawn) this.endEditing();
    this.drag.set(drawn);
  }

  protected make(span: RowDragSpan): void {
    const drag = this.inEdit(span.from)
      ? null
      : dragHours(this.times(), span.from, span.to, this.isFull());
    const hovered = this.hovered();
    // The mouse rests on the hour the drag reached, which the list may have scrolled under it since
    // the last hour it came to; on none if it is off the hours.
    const under = this.drag() && hovered !== null ? span.to : hovered;
    this.drag.set(null);
    this.held.set(null);
    if (drag) this.change(drag.times, under);
  }

  protected over(event: PointerEvent, hour: number): void {
    if (event.pointerType === 'touch') return;
    this.hovered.set(hour);
    this.pressElsewhere.set(event.buttons !== 0 && !this.pressedHere);
    if (hour !== this.rested()) this.rested.set(null);
  }

  protected pressed(event: PointerEvent): void {
    this.pressedHere = event.target instanceof Node && this.host.contains(event.target);
  }

  protected out(): void {
    this.hovered.set(null);
    this.rested.set(null);
  }

  /**
   * A pointer's press counts only on a "+" that is shown; the keyboard has it in sight with the
   * focus, and its press comes with no count of clicks.
   */
  protected save(row: HourRow, event: MouseEvent): void {
    if (row.time === null || (event.detail > 0 && !row.offered)) return;
    const hours = hoursOf(row.time);
    this.change(saveTime(this.times(), row.time));
    this.focus(row.hour);
    // Fading behind the saved time's, the wide band of the marks would be cut into its hours.
    afterNextRender(
      () => {
        const rows = [...this.host.querySelectorAll('.row')];
        // The gap above the first hour is drawn by the hour before.
        endFades(rows.filter((_, hour) => hours.includes(hour) || hours.includes(hour + 1)));
      },
      { injector: this.injector },
    );
  }

  /** `null` for a press on the pill of the time being edited, which only ends the edit. */
  protected edits(time: DayTime | null): void {
    const ended = this.editing();
    this.endEditing();
    this.held.set(null);
    this.edit.set(time && { saved: time, now: time });
    const hours = hoursOf(time);
    const [first, last = first] = [hours[0], hours.at(-1)];
    if (first !== undefined && last !== undefined) this.scroller().reveal(first - 1, last);
    // The pill pressed to end its edit is another once its time has changed, or is gone into the
    // pill of the saved time it joined: the focus stays with its time.
    const now = ended && savedLike(this.times(), ended.now);
    if (time === null && now) this.savedPills().focus(now);
  }

  protected nudge(event: Event, by: -1 | 1): void {
    const edit = this.editing();
    const [hour] = hoursOf(edit?.now ?? null);
    // `SavedPills` marks the pill of the item pinned `aria-pressed`.
    const onItsPill = (event.target as Element).getAttribute('aria-pressed') === 'true';
    if (edit?.now.kind !== 'single' || hour === undefined || !onItsPill) return;
    event.preventDefault();
    this.move(hour, by);
  }

  /** The pills pass the focus on among themselves; with none left it goes back to the hours. */
  protected remove(time: DayTime): void {
    this.times.update((times) => removeSavedTime(times, time));
    if (this.times().saved.length > 0) return;
    afterNextRender(
      () => {
        this.focus(this.tabStop());
      },
      { injector: this.injector },
    );
  }

  protected clear(): void {
    this.held.set(null);
    this.times.set(NO_TIMES);
    afterNextRender(
      () => {
        this.focus(this.tabStop());
      },
      { injector: this.injector },
    );
  }

  /**
   * On the column, its hours, arrows and pills say what a press does to the edit, and ︿ ﹀ only
   * bring its hours into sight.
   */
  private clicked(event: Event): void {
    if (!this.host.contains(event.target as Node | null)) this.endEditing();
  }

  /**
   * The focus that goes nowhere, as after a press on what takes none, does not end the edit: the
   * press says what becomes of it.
   */
  protected left(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    if (this.host.contains(to)) return;
    if (to !== null) this.endEditing();
    const held = this.held();
    if (held !== null) this.make({ from: held, to: this.tabStop() });
  }

  protected focus(hour: number): void {
    this.buttons()[hour]?.nativeElement.focus();
  }

  private inEdit(hour: number): boolean {
    const edit = this.editing();
    return edit !== null && markAt([edit.now], hour).part !== 'free';
  }

  /**
   * The edit of a saved time going on ends with its time, as a press elsewhere ends it: for the
   * page that takes the column away, so that nothing edited is lost with it.
   */
  settle(): void {
    this.endEditing();
  }

  private endEditing(): void {
    const edit = this.editing();
    this.edit.set(null);
    if (edit) this.times.update((times) => endEdit(times, edit, this.isFull()));
  }

  private isFull(): boolean {
    return this.full()();
  }

  private change(times: DayTimes, under: number | null = this.hovered()): void {
    this.times.set(times);
    this.rested.set(under);
  }
}

function hoursOf(time: DayTime | null): readonly number[] {
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  return time ? hours.filter((hour) => markAt([time], hour).part !== 'free') : [];
}

type DragPart = 'anchor' | 'way' | 'reached';

function dragPartOf(drag: HourDrag, hour: number): DragPart | null {
  const { part } = markAt([drag.drawn], hour);
  if (part === 'free') return null;
  if (hour === drag.anchor) return 'anchor';
  return part === 'between' ? 'way' : 'reached';
}

/**
 * Until it is released, a range being made is no time yet: its hours are drawn one by one, with no
 * arrows, and a time marked under it is still marked. Its ends read the minutes the release gives
 * them; an hour between, those of a time marked on it.
 */
function draggedRow(
  hour: number,
  part: DragPart,
  before: HourMark,
  drag: HourDrag,
  framed: number,
): HourRow {
  const single = before.part === 'single';
  const { minutes } = single && part === 'way' ? before : markAt([drag.drawn], hour);
  return {
    hour,
    part: single ? 'single' : 'free',
    time: null,
    classes: `drag-${part}${single ? ' single' : ''}`,
    minutes,
    label: `${String(hour)}${minutes}`,
    range: null,
    marked: single,
    moves: false,
    atFirstQuarter: true,
    atLastQuarter: true,
    savable: false,
    offered: false,
    reachable: false,
    framed,
  };
}

/**
 * `goesOn`: the hour after shows the saved times too. Their band crosses the gap to it only then:
 * beside a time drawn on the band, the gap stays white above it as under it.
 */
function classesOf(
  part: HourMark['part'],
  edited: boolean,
  saved: readonly HourMark['part'][],
  goesOn: boolean,
): string {
  if (part !== 'free') return `${part} marked${edited ? ' edited' : ''}`;
  if (saved.every((each) => each === 'free')) return '';
  const joined = goesOn && saved.some((each) => each === 'start' || each === 'between');
  return `saved${joined ? ' joined' : ''}`;
}

function read(time: string): string {
  return `${String(Number(time.slice(0, 2)))}${time.slice(2)}`;
}
