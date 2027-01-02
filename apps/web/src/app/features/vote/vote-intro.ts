import { Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { PublicEvent } from '@qando/contracts/public-events';
import { capitalised, longDate } from './display';

@Component({
  selector: 'app-vote-intro',
  imports: [TranslocoPipe],
  styleUrl: './vote-intro.scss',
  templateUrl: './vote-intro.html',
})
export class VoteIntro {
  readonly event = input.required<PublicEvent>();

  private readonly locale = inject(TranslocoService).getActiveLang();

  protected readonly organizer = computed(() =>
    capitalised(this.event().organizerName, this.locale),
  );

  protected readonly hasTimes = computed(() =>
    this.event().options.some((option) => option.time !== null),
  );

  protected readonly deadline = computed(() => longDate(this.event().deadline, this.locale));
}
