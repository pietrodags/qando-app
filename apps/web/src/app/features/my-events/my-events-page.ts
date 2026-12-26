import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { type MyEvent, myEventsEndpoint } from '@qando/contracts';
import { apiError, apiResource } from '../../core/api/api-resource';
import { signInAgainOnceEnded } from '../../core/auth/session-ended';
import { Arrival } from '../../shared/ui/arrival';
import { ErrorState } from '../../shared/ui/error-state';
import { backTrail } from '../../shared/ui/back-link';
import { LoadingState } from '../../shared/ui/loading-state';
import { NewEventButton } from '../create/new-event-button';
import { WizardDrafts } from '../create/wizard-draft';
import { longDate } from '../vote/display';

interface Row {
  readonly id: string;
  readonly title: string;
  /** The catalogue's line, with its own markup around the date; never the organizer's text. */
  readonly line: string;
  readonly ended: boolean;
}

@Component({
  selector: 'app-my-events-page',
  imports: [Arrival, ErrorState, LoadingState, NewEventButton, RouterLink, TranslocoPipe],
  styleUrl: './my-events-page.scss',
  templateUrl: './my-events-page.html',
  host: { '(window:resize)': 'measure()' },
})
export class MyEventsPage {
  protected readonly trail = backTrail();
  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();

  protected readonly events = apiResource(myEventsEndpoint);
  protected readonly rows = computed<readonly Row[]>(() =>
    (this.events.value() ?? []).map((event) => this.rowOf(event)),
  );
  protected readonly sessionEnded = computed<boolean>(
    () => apiError(myEventsEndpoint, this.events.error())?.status === 401,
  );
  protected readonly moreBelow = signal<boolean>(false);

  private readonly listElement = viewChild<ElementRef<HTMLElement>>('list');

  constructor() {
    signInAgainOnceEnded(this.sessionEnded, '/my-events');
    // An event sent as the wizard was left may be stored after the list was read.
    const { creations } = inject(WizardDrafts);
    let listed = creations();
    effect(() => {
      const created = creations();
      // A reading on its way may be of before too: a resource is not read again until it ends.
      if (created === listed || this.events.isLoading()) return;
      listed = created;
      this.events.reload();
    });
    afterRenderEffect(() => {
      this.measure();
    });
  }

  protected measure(): void {
    const list = this.listElement()?.nativeElement;
    if (!list) return;
    // A fraction of a pixel left, from zooming, is none.
    this.moreBelow.set(list.scrollHeight - list.clientHeight - list.scrollTop >= 1);
  }

  private rowOf({ id, title, state, deadline }: MyEvent): Row {
    if (state === 'confirmed') {
      return { id, title, line: this.transloco.translate('myEvents.state.confirmed'), ended: true };
    }
    const line = this.transloco.translate(`manage.state.${state}`, {
      deadline: longDate(deadline, this.locale),
    });
    return { id, title, line, ended: state === 'closed' };
  }
}
