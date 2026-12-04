import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import type { CarriedState } from '../../shared/ui/back-link';
import { HoverTip } from '../../shared/ui/hover-tip';
import { ShareLinks } from '../../shared/ui/share-links';
import { Tooltip } from '../../shared/ui/tooltip';
import { ManageSection } from './manage-section';

interface EventLink {
  readonly name: string;
  readonly path: string;
  readonly url: string;
  readonly words: string;
  readonly opens: boolean;
}

/** Without the management link: it is the one the organizer is using. */
@Component({
  selector: 'app-event-links',
  imports: [HoverTip, ManageSection, RouterLink, ShareLinks, Tooltip, TranslocoPipe],
  styleUrl: './event-links.scss',
  templateUrl: './event-links.html',
})
export class EventLinks {
  readonly participationId = input.required<string>();
  readonly resultsId = input.required<string>();
  readonly title = input.required<string>();
  /** What opening the results here carries, for their arrow back to the page (`backTrail`). */
  readonly onward = input<CarriedState>({});

  protected readonly host = location.host;

  protected readonly links = computed<readonly EventLink[]>(() => {
    const vote = `/vote/${this.participationId()}`;
    const results = `/results/${this.resultsId()}`;
    return [
      {
        name: 'manage.links.vote',
        path: vote,
        url: `${location.origin}${vote}`,
        words: 'common.share.voteText',
        opens: false,
      },
      {
        name: 'manage.links.results',
        path: results,
        url: `${location.origin}${results}`,
        words: 'manage.links.resultsText',
        opens: true,
      },
    ];
  });
}
