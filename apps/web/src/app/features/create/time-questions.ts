import {
  Component,
  type ElementRef,
  Injector,
  type WritableSignal,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  viewChildren,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import type { DateInterpretation } from '@qando/contracts/date-interpretations';
import { PageFocus } from '../../shared/ui/page-focus';
import type { HalfOfDay } from './reading';
import { type QuestionLine, questionLines } from './reading-words';

type Question = DateInterpretation['questions'][number];

type Picked = readonly (HalfOfDay | undefined)[];

@Component({
  selector: 'app-time-questions',
  styleUrl: './time-questions.scss',
  templateUrl: './time-questions.html',
})
export class TimeQuestions {
  readonly questions = input.required<readonly Question[]>();
  /** Every question has its answer: the answers, in the order of the questions. */
  readonly answered = output<readonly HalfOfDay[]>();

  private readonly transloco = inject(TranslocoService);
  private readonly injector = inject(Injector);
  private readonly pageFocus = inject(PageFocus);
  private readonly answers = viewChildren<ElementRef<HTMLButtonElement>>('answer');

  protected readonly halves: readonly HalfOfDay[] = ['morning', 'afternoon'];
  protected readonly lines = computed<readonly QuestionLine[]>(() =>
    questionLines(this.questions(), this.transloco),
  );
  protected readonly picked: WritableSignal<Picked> = linkedSignal<readonly Question[], Picked>({
    source: this.questions,
    computation: () => [],
  });

  constructor() {
    // Each reading's questions take the focus from where the phrase was sent, unless the person
    // put it elsewhere while it was read.
    effect(() => {
      this.questions();
      afterNextRender(
        () => {
          this.pageFocus.moveTo(this.answers()[0]?.nativeElement);
        },
        { injector: this.injector },
      );
    });
  }

  protected pick(question: number, half: HalfOfDay): void {
    const picked = this.questions().map((_, each) =>
      each === question ? half : this.picked()[each],
    );
    this.picked.set(picked);
    if (picked.every((each) => each !== undefined)) this.answered.emit(picked);
  }
}
