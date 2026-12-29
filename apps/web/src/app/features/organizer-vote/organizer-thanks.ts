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
import { TranslocoPipe } from '@jsverse/transloco';
import type { ManagedEvent } from '@qando/contracts';
import { PageFocus } from '../../shared/ui/page-focus';
import { ShareLinks } from '../../shared/ui/share-links';

@Component({
  selector: 'app-organizer-thanks',
  imports: [ShareLinks, TranslocoPipe],
  styleUrl: './organizer-thanks.scss',
  templateUrl: './organizer-thanks.html',
})
export class OrganizerThanks {
  readonly event = input.required<ManagedEvent>();
  readonly updated = input(false);
  readonly manage = output();

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  private readonly pageFocus = inject(PageFocus);
  protected readonly voteUrl = computed<string>(
    () => `${location.origin}/vote/${this.event().participationId}`,
  );

  constructor() {
    afterNextRender(() => {
      this.pageFocus.moveTo(this.heading().nativeElement, { preventScroll: true });
    });
  }
}
