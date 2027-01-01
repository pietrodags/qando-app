import { Component, DestroyRef, inject, input, resource } from '@angular/core';
import { Router } from '@angular/router';
import type { ManagedEvent } from '@qando/contracts/management';
import { backTrail } from '../../shared/ui/back-link';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { backToManagement } from '../manage/back-to-management';
import { EventManagement } from '../manage/event-management';
import { OrganizerVote } from './organizer-vote';

/** For whoever manages the event, also by its management link alone. */
@Component({
  selector: 'app-organizer-vote-page',
  imports: [ErrorState, LoadingState, OrganizerVote],
  styleUrl: './organizer-vote-page.scss',
  template: `
    <main class="page">
      @if (view.hasValue()) {
        @if (view.value(); as event) {
          <app-organizer-vote [event]="event" (leave)="back()" />
        }
      } @else if (view.error()) {
        <app-error-state [error]="view.error()" (retry)="view.reload()" />
      } @else {
        <app-loading-state />
      }
    </main>
  `,
})
export class OrganizerVotePage {
  /** The route's parameter of this name. */
  readonly eventId = input.required<string>();

  private readonly management = inject(EventManagement);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly trail = backTrail();

  protected readonly view = resource<ManagedEvent | null, string>({
    params: () => this.eventId(),
    loader: async ({ params }) => {
      const read = await this.management.read(params);
      if (read.kind === 'managed' && read.event.state === 'open') return read.event;
      // It says why there is no voting, or asks to sign in.
      if (!this.destroyRef.destroyed) this.back();
      return null;
    },
  });

  protected back(): void {
    backToManagement(this.router, this.eventId(), null, this.trail().back?.state);
  }
}
