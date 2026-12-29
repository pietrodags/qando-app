import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { type VotingLink, votingLink } from '../../core/api/voting-link';
import { type CalendarWords, calendarWords } from '../../shared/ui/calendar-words';
import { PageFocus } from '../../shared/ui/page-focus';
import { ShareLinks } from '../../shared/ui/share-links';
import { today } from './today';
import type { CreatedEvent } from './wizard-finish';

@Component({
  selector: 'app-create-done',
  imports: [RouterLink, ShareLinks, TranslocoPipe],
  styleUrl: './create-done.scss',
  templateUrl: './create-done.html',
})
export class CreateDone {
  readonly event = input.required<CreatedEvent>();
  readonly again = output();

  private readonly words: CalendarWords = calendarWords(inject(TranslocoService).getActiveLang());
  protected readonly host = location.host;
  protected readonly link = computed<VotingLink>(() => votingLink(this.event().participationId));
  protected readonly resultsDay = computed<string>(() =>
    this.words.dayName(this.event().deadline, today()),
  );

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly pageFocus = inject(PageFocus);

  constructor() {
    afterNextRender(() => {
      this.pageFocus.moveTo(this.heading().nativeElement, { preventScroll: true });
    });
  }
}
