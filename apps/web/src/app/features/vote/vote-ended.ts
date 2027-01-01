import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  contentChild,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { Option } from '@qando/contracts/public-events';
import { Arrival } from '../../shared/ui/arrival';
import { BackLink } from '../../shared/ui/back-link';
import { Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { capitalised, optionInFull, zoneCity } from './display';

export type LateNotice = 'lateVote' | 'lateEdit';

export type ClosedNotice = 'voted' | LateNotice;

export type Ended =
  | {
      readonly kind: 'closed';
      readonly title: string;
      readonly organizerName: string;
      readonly notice: ClosedNotice | null;
    }
  | {
      readonly kind: 'confirmed';
      readonly title: string;
      readonly organizerName: string;
      readonly option: Option;
      readonly timeZone: string;
      readonly notice: LateNotice | null;
    }
  | { readonly kind: 'cancelled'; readonly title: string };

/**
 * What the page puts in the card goes under its lines, but an `app-back-link`, which goes before
 * the title.
 */
@Component({
  selector: 'app-vote-ended',
  imports: [TranslocoPipe, Unfold],
  hostDirectives: [Arrival],
  styleUrl: './vote-ended.scss',
  templateUrl: './vote-ended.html',
  host: { '[class]': 'ended().kind' },
})
export class VoteEnded {
  readonly ended = input.required<Ended>();

  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly pageFocus = inject(PageFocus);
  protected readonly arrow = contentChild(BackLink);

  protected readonly organizer = computed(() => {
    const ended = this.ended();
    return ended.kind === 'cancelled' ? '' : capitalised(ended.organizerName, this.locale);
  });

  protected readonly confirmedDate = computed<string>(() => {
    const ended = this.ended();
    return ended.kind === 'confirmed'
      ? optionInFull(ended.option, this.locale, (key, params) =>
          this.transloco.translate(key, params),
        )
      : '';
  });

  protected readonly notice = computed<ClosedNotice | null>(() => {
    const ended = this.ended();
    return ended.kind === 'cancelled' ? null : ended.notice;
  });

  protected readonly confirmedZone = computed(() => {
    const ended = this.ended();
    return ended.kind === 'confirmed' && ended.option.time !== null
      ? zoneCity(ended.timeZone)
      : null;
  });

  constructor() {
    afterNextRender(() => {
      this.pageFocus.moveTo(this.heading().nativeElement, { preventScroll: true });
    });
  }
}
