import {
  Component,
  type ElementRef,
  afterRenderEffect,
  effect,
  inject,
  input,
  linkedSignal,
  resource,
  viewChild,
  type WritableSignal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { ManagedEvent } from '@qando/contracts';
import { requestFailure } from '../../core/api/request-failure';
import { ManagementTokens } from '../../core/auth/management-tokens';
import { signInFrom } from '../../core/auth/sign-in-return';
import { Arrival } from '../../shared/ui/arrival';
import { ErrorState } from '../../shared/ui/error-state';
import { GiveWay } from '../../shared/ui/give-way';
import { HoverTip } from '../../shared/ui/hover-tip';
import { Grow } from '../../shared/ui/motion';
import { LoadingState } from '../../shared/ui/loading-state';
import { ShareLinks } from '../../shared/ui/share-links';
import { Tooltip } from '../../shared/ui/tooltip';
import { longDate } from '../vote/display';
import { VoteEnded } from '../vote/vote-ended';
import { BackLink, backTrail } from '../../shared/ui/back-link';
import { notSavedOnArrival } from './back-to-management';
import { CancelEvent } from './cancel-event';
import { EventDeadline } from './event-deadline';
import { EventEmails } from './event-emails';
import { EventLinks } from './event-links';
import { EventManagement, type Management } from './event-management';
import { FinalDate, type FinalDateNotice } from './final-date';

@Component({
  selector: 'app-manage-page',
  imports: [
    Arrival,
    BackLink,
    CancelEvent,
    ErrorState,
    EventDeadline,
    EventEmails,
    EventLinks,
    FinalDate,
    GiveWay,
    Grow,
    HoverTip,
    LoadingState,
    RouterLink,
    ShareLinks,
    Tooltip,
    TranslocoPipe,
    VoteEnded,
  ],
  styleUrl: './manage-page.scss',
  templateUrl: './manage-page.html',
})
export class ManagePage {
  /** The route's parameter of this name. */
  readonly eventId = input.required<string>();

  private readonly management = inject(EventManagement);
  private readonly tokens = inject(ManagementTokens);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();

  protected readonly view = resource<Management, { eventId: string; claims: number }>({
    params: () => ({ eventId: this.eventId(), claims: this.tokens.claims() }),
    loader: ({ params }) => this.management.read(params.eventId),
  });
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly sending: WritableSignal<boolean> = linkedSignal<string, boolean>({
    source: () => this.eventId(),
    computation: () => false,
  });
  private readonly failed: WritableSignal<unknown> = linkedSignal<string, unknown>({
    source: () => this.eventId(),
    computation: () => null,
  });
  protected readonly failure = requestFailure(() => this.failed());
  private readonly notSaved = notSavedOnArrival();
  protected readonly trail = backTrail();
  protected readonly notice: WritableSignal<FinalDateNotice | null> = linkedSignal<
    string,
    FinalDateNotice | null
  >({
    source: () => this.eventId(),
    computation: (_eventId, previous) => (previous === undefined ? this.notSaved : null),
  });

  private readonly refusedHeading = viewChild<ElementRef<HTMLElement>>('refusedHeading');

  constructor() {
    // A refusal replaces the page, also after a confirmation: a screen reader follows it.
    afterRenderEffect({
      // In the last phase: a dialog open in what goes, closed as that goes, would keep the focus.
      read: () => {
        this.refusedHeading()?.nativeElement.focus({ preventScroll: true });
      },
    });
    // On opening, or when the session ends while the page is open; back leads past it.
    effect(() => {
      if (!this.view.hasValue() || this.view.value().kind !== 'signIn') return;
      const signIn = this.router.createUrlTree(['/sign-in'], {
        queryParams: signInFrom(this.router.url),
      });
      void this.router.navigateByUrl(signIn, { replaceUrl: true });
    });
  }

  protected stateOf({ state, deadline, voters }: ManagedEvent): StateLine {
    return {
      voting: this.transloco.translate(`manage.state.${state}`, {
        deadline: longDate(deadline, this.locale),
      }),
      voters: this.transloco.translate('manage.voters', { count: voters }),
    };
  }

  protected async confirm(optionId: string): Promise<void> {
    const eventId = this.eventId();
    // The page may have moved to another event meanwhile (back or forward in the history): the
    // answer, and whether it is on its way or failed, is not that event's.
    const current = () => this.eventId() === eventId;
    this.sending.set(true);
    this.failed.set(null);
    this.notice.set(null);
    try {
      const answer = await this.management.confirm(eventId, optionId);
      if (!current()) return;
      if (answer.kind === 'optionsChanged') {
        this.view.set({ kind: 'managed', event: answer.event });
        this.notice.set('optionsChanged');
      } else {
        this.view.set(answer);
      }
    } catch (error) {
      if (current()) this.failed.set(error);
    } finally {
      if (current()) this.sending.set(false);
    }
  }
}

/** Catalogue markup around a date and a count, shown as HTML: never the organizer's text. */
interface StateLine {
  readonly voting: string;
  readonly voters: string;
}
