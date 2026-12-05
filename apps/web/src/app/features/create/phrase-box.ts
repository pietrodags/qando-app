import {
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { DateInterpretation } from '@qando/contracts';
import { PageFocus } from '../../shared/ui/page-focus';
import type { DateSelection } from './date-selection';
import { Dictation } from './dictation';
import { NoticeBox, type NoticeLine } from './notice-box';
import { PhraseReader } from './phrase-reader';
import { type HalfOfDay, markingOf } from './reading';
import { noticeLines } from './reading-words';
import { TimeQuestions } from './time-questions';

/** The `max` of `text` in `dateInterpretationBodySchema`, written out. */
const MAX_LENGTH = 120;

export interface PhraseMarked {
  /** The dates and times chosen, in place of those chosen before. */
  readonly selection: DateSelection;
  /** What the reading tells about them, to show with the calendar. */
  readonly lines: readonly NoticeLine[];
}

@Component({
  selector: 'app-phrase-box',
  imports: [Dictation, NoticeBox, TimeQuestions, TranslocoPipe],
  styleUrl: './phrase-box.scss',
  templateUrl: './phrase-box.html',
})
export class PhraseBox {
  /** The page's, so that it is there the next time the box opens. */
  readonly text = model.required<string>();
  /** Times were asked for before the phrase: they stay asked for whatever it says. */
  readonly timed = input.required<boolean>();
  /** The zone in which the phrase is read (today, "el viernes"); the person's own without one. */
  readonly timeZone = input<string>();
  /** A phrase gave dates: whoever shows the box closes it. */
  readonly marked = output<PhraseMarked>();
  /** Its "X" was pressed: whoever shows the box closes it. */
  readonly closed = output();

  private readonly reader = inject(PhraseReader);
  private readonly pageFocus = inject(PageFocus);
  private readonly transloco = inject(TranslocoService);
  private readonly field = viewChild.required<ElementRef<HTMLTextAreaElement>>('field');
  private readonly dictation = viewChild.required(Dictation);

  protected readonly max = MAX_LENGTH;
  protected readonly waiting = signal(false);
  protected readonly asking = signal<DateInterpretation | null>(null);
  protected readonly told = signal<readonly NoticeLine[]>([]);
  protected readonly unread = signal<'failed' | 'limited' | 'denied' | null>(null);
  readonly ready = computed<boolean>(() => this.text().trim() !== '' && !this.waiting());

  /** Raised when an answer awaited stops being wanted (`clear()`, the box's end), to drop it. */
  private dropped = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.dropped += 1));
    afterNextRender(() => {
      this.field().nativeElement.focus();
    });
  }

  clear(): void {
    this.dictation().stop();
    this.dropped += 1;
    this.waiting.set(false);
    this.asking.set(null);
    this.told.set([]);
    this.unread.set(null);
    this.text.set('');
    this.field().nativeElement.focus();
  }

  protected entered(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.shiftKey || key.isComposing) return;
    event.preventDefault();
    void this.generate();
  }

  async generate(): Promise<void> {
    if (!this.ready()) return;
    this.pageFocus.asked();
    this.dictation().stop();
    this.waiting.set(true);
    this.asking.set(null);
    this.told.set([]);
    this.unread.set(null);
    const dropped = this.dropped;
    const read = await this.reader.read(this.text(), this.timeZone());
    if (dropped !== this.dropped) return;
    this.waiting.set(false);
    if (read.kind !== 'read') {
      this.unread.set(read.kind);
      return;
    }
    if (read.reading.questions.length > 0) this.asking.set(read.reading);
    else this.mark(read.reading, []);
  }

  protected mark(reading: DateInterpretation, answers: readonly HalfOfDay[]): void {
    const selection = markingOf(reading, answers, this.timed());
    const lines = noticeLines(reading, answers, this.transloco);
    if (reading.options.length === 0) this.told.set(lines);
    else this.marked.emit({ selection, lines });
  }
}
