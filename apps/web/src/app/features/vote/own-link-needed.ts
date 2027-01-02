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
import type { PublicEvent } from '@qando/contracts/public-events';
import { Arrival } from '../../shared/ui/arrival';
import { PageFocus } from '../../shared/ui/page-focus';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { capitalised } from './display';
import { VoteIntro } from './vote-intro';

export type WhyOwnLink =
  /** Opened from the participation link. */
  | 'groupLink'
  /** Opened from a link copied in part, or of somebody no longer on the list. */
  | 'unknownLink'
  /** A vote was refused: the organizer has chosen who votes since the page was opened. */
  | 'refused'
  /** A vote sent from a link of their own was refused: the organizer has taken them off the list. */
  | 'takenOff';

@Component({
  selector: 'app-own-link-needed',
  imports: [PrivacyLink, TranslocoPipe, VoteIntro],
  hostDirectives: [Arrival],
  styleUrl: './own-link-needed.scss',
  template: `
    <app-vote-intro [event]="event()" />
    <p #notice class="notice" tabindex="-1">
      <strong>{{ 'vote.ownLink.' + why() + '.lead' | transloco }}</strong>
      {{ 'vote.ownLink.' + why() + '.help' | transloco: { organizer: organizer() } }}
    </p>
    <p class="privacy"><app-privacy-link /></p>
  `,
})
export class OwnLinkNeeded {
  readonly event = input.required<PublicEvent>();
  readonly why = input.required<WhyOwnLink>();

  private readonly locale = inject(TranslocoService).getActiveLang();
  private readonly notice = viewChild.required<ElementRef<HTMLElement>>('notice');
  private readonly pageFocus = inject(PageFocus);

  protected readonly organizer = computed(() =>
    capitalised(this.event().organizerName, this.locale),
  );

  constructor() {
    // So that a screen reader follows the page when a refused vote turns it into this card.
    afterNextRender(() => {
      this.pageFocus.moveTo(this.notice().nativeElement, { preventScroll: true });
    });
  }
}
