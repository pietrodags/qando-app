import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { LinkCopier } from '../../shared/ui/link-copier';
import { PageFocus } from '../../shared/ui/page-focus';
import { capitalised, longDate } from './display';

@Component({
  selector: 'app-vote-thanks',
  imports: [TranslocoPipe],
  styleUrl: './vote-thanks.scss',
  templateUrl: './vote-thanks.html',
})
export class VoteThanks {
  readonly organizerName = input.required<string>();
  /** As `YYYY-MM-DD`. */
  readonly deadline = input.required<string>();
  /**
   * The private edit link, a path: `/vote/:id/my-vote#t=<token>`. Null where the voter's email
   * finds the vote.
   */
  readonly editLink = input.required<string | null>();
  readonly updated = input(false);

  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();
  private readonly copier = inject(LinkCopier);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly pageFocus = inject(PageFocus);

  protected readonly organizer = computed(() => capitalised(this.organizerName(), this.locale));
  protected readonly from = computed(() => longDate(this.deadline(), this.locale));

  constructor() {
    afterNextRender(() => {
      this.pageFocus.moveTo(this.heading().nativeElement, { preventScroll: true });
    });
  }

  protected copy(editLink: string): Promise<void> {
    return this.copier.copy(`${location.origin}${editLink}`);
  }
}
