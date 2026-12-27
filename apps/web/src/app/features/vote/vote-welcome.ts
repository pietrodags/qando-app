import {
  Component,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
import { FormField, form, validate } from '@angular/forms/signals';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { PublicEvent } from '@qando/contracts';
import { VOTER_NAME_MAX_LENGTH, isValidVoterName } from '@qando/domain';
import { type RequestFailure, waiting } from '../../core/api/request-failure';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { FailureNotice } from '../../shared/ui/failure-notice';
import { Swap, Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { capitalised, longDate } from './display';

export type VoteNotice = 'alreadyVoted' | 'unknownLink' | 'optionsChanged';

/** From this width the keyboard no longer covers the page, so the name field takes the cursor. */
const AUTOFOCUS_QUERY = '(min-width: 650px)';

@Component({
  selector: 'app-vote-welcome',
  imports: [CharacterLimit, FailureNotice, FormField, PrivacyLink, Swap, TranslocoPipe, Unfold],
  styleUrl: './vote-welcome.scss',
  templateUrl: './vote-welcome.html',
})
export class VoteWelcome {
  readonly event = input.required<PublicEvent>();
  readonly name = model('');
  readonly choose = output();
  readonly quickVote = output();
  readonly sending = input(false);
  readonly quickVoteFailure = input<RequestFailure | null>(null);
  readonly notice = input<VoteNotice | null>(null);

  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly pageFocus = inject(PageFocus);
  private readonly locale = inject(TranslocoService).getActiveLang();

  protected readonly organizer = computed(() =>
    capitalised(this.event().organizerName, this.locale),
  );

  protected readonly hasTimes = computed(() =>
    this.event().options.some((option) => option.time !== null),
  );

  protected readonly deadline = computed(() => longDate(this.event().deadline, this.locale));

  protected readonly voterName = form(this.name, (path) => {
    validate(path, ({ value }) => (isValidVoterName(value()) ? null : { kind: 'voterName' }));
  });

  protected readonly nameLimit = VOTER_NAME_MAX_LENGTH;

  protected readonly canVote = computed(
    () =>
      !this.sending() &&
      !waiting(this.quickVoteFailure()) &&
      (this.event().voterIdentity === 'anonymous' || this.voterName().valid()),
  );

  constructor() {
    afterNextRender(() => {
      if (window.matchMedia(AUTOFOCUS_QUERY).matches)
        this.pageFocus.moveTo(this.nameField()?.nativeElement);
    });
  }
}
