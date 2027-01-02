import {
  Component,
  type Signal,
  computed,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
  ElementRef,
  Injector,
  afterNextRender,
} from '@angular/core';
import { Router } from '@angular/router';
import type { ManagedEvent } from '@qando/contracts/management';
import { Session } from '../../core/auth/session';
import { markedSignedIn } from '../../core/auth/signed-in-mark';
import { SignOut } from '../../core/auth/sign-out';
import { ErrorState } from '../../shared/ui/error-state';
import { LoadingState } from '../../shared/ui/loading-state';
import { MyVotes } from '../vote/my-votes';
import { VotePage } from '../vote/vote-page';
import { OrganizerVote } from './organizer-vote';
import { ownedBySession } from './owned-by-session';

interface Asked {
  readonly eventId: string;
  readonly byPrivateLink: boolean;
  readonly organizers: boolean | undefined;
  readonly signedIn: boolean;
}

interface Shown {
  readonly voters: boolean;
  readonly signedOut: boolean;
}

/**
 * The page of the voting link: the organizer's own vote for the account that owns the event, while
 * voting is open and no private link was opened, save one found to be of no vote and of nobody on
 * the event's list; the voting page otherwise. Only the session tells the organizer: a helper may
 * hold the event's management token in this browser, and votes as themself.
 */
@Component({
  selector: 'app-voting-link-page',
  imports: [ErrorState, LoadingState, OrganizerVote, VotePage],
  styleUrl: './organizer-vote-page.scss',
  // It stays as one page takes the place of the other, for the focus to have where to go.
  host: { tabindex: '-1' },
  template: `
    @if (shown().voters) {
      <app-vote-page
        [eventId]="eventId()"
        [signedOut]="shown().signedOut"
        [organizerVoted]="organizerVoted()"
        (unknownLink)="withoutVote.set(eventId())"
      />
    } @else {
      <main class="page">
        @if (own.hasValue()) {
          @if (own.value(); as event) {
            <app-organizer-vote
              [event]="event"
              [ownersSession]="true"
              [linkUnknown]="withoutVote() === eventId()"
              (leave)="toManagement()"
            />
          }
        } @else if (own.error()) {
          <app-error-state [error]="own.error()" (retry)="own.reload()" />
        } @else {
          <app-loading-state />
        }
      </main>
    }
  `,
})
export class VotingLinkPage {
  /** The route's parameter of this name. */
  readonly eventId = input.required<string>();

  private readonly session = inject(Session);
  private readonly ownedBySession = ownedBySession();
  private readonly myVotes = inject(MyVotes);
  private readonly router = inject(Router);

  /** By itself, not read in `own`: a change of the account's name alone asks nothing again. */
  private readonly email = computed(() => this.session.account()?.email);
  /** The event whose private link was found to be of no vote and of nobody on its list. */
  protected readonly withoutVote = signal<string | null>(null);
  /**
   * Its vote is the one meant, whoever is signed in; with none, it is as the voting link. Not
   * read again as the voting page takes the link's vote away from `MyVotes`.
   */
  private readonly byPrivateLink = computed(
    () => this.withoutVote() !== this.eventId() && this.myVotes.openedByLink(this.eventId()),
  );
  protected readonly own = resource<
    ManagedEvent | null,
    { readonly eventId: string; readonly email: string } | undefined
  >({
    params: () => {
      const [eventId, email] = [this.eventId(), this.email()];
      return email === undefined || this.byPrivateLink() ? undefined : { eventId, email };
    },
    loader: ({ params }) => this.ownedBySession(params.eventId),
  });
  protected readonly organizerVoted = computed<boolean>(
    () => this.own.hasValue() && (this.own.value()?.organizerVote ?? null) !== null,
  );
  private readonly organizers = computed<boolean | undefined>(() => {
    if (this.byPrivateLink()) return false;
    if (this.own.hasValue()) return this.own.value()?.state === 'open';
    const account = this.session.account();
    return account === null || (account === undefined && !markedSignedIn()) ? false : undefined;
  });
  /** The voting page stays, with what is half done on it, while another account is asked about. */
  protected readonly shown: Signal<Shown> = linkedSignal<Asked, Shown>({
    source: () => ({
      eventId: this.eventId(),
      byPrivateLink: this.byPrivateLink(),
      organizers: this.organizers(),
      signedIn: this.email() !== undefined,
    }),
    computation: ({ eventId, byPrivateLink, organizers, signedIn }, previous) => {
      const before = previous?.source.eventId === eventId ? previous : null;
      const stays = before?.source.byPrivateLink === byPrivateLink && before.value.voters;
      return {
        voters: organizers === undefined ? stays : !organizers,
        signedOut:
          !signedIn && before !== null && (before.source.signedIn || before.value.signedOut),
      };
    },
  });

  constructor() {
    const injector = inject(Injector);
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Whoever else wants to vote here signs the organizer out: the voting page comes in its place.
    inject(SignOut).stayOn({
      halfDone: () => !this.shown().voters,
      signedOut: () => {
        afterNextRender(
          () => {
            if (document.activeElement === document.body) host.focus({ preventScroll: true });
          },
          { injector },
        );
      },
    });
  }

  protected toManagement(): void {
    void this.router.navigate(['/manage', this.eventId()]);
  }
}
