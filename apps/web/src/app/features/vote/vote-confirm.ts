import {
  Component,
  DestroyRef,
  type ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { summaryOf } from '@qando/domain';
import { type RequestFailure, waiting } from '../../core/api/request-failure';
import { FailureNotice } from '../../shared/ui/failure-notice';
import type { Answers } from './answers';
import { longDate } from './display';

let nextId = 0;

/** Covers the step's card; the page makes the step under it inert. */
@Component({
  selector: 'app-vote-confirm',
  imports: [FailureNotice, TranslocoPipe],
  styleUrl: './vote-confirm.scss',
  templateUrl: './vote-confirm.html',
})
export class VoteConfirm {
  readonly answers = input.required<Answers>();
  /** As `YYYY-MM-DD`. */
  readonly deadline = input.required<string>();
  /** The catalogue's key of what the vote does once sent, and until when it can be changed. */
  readonly editable = input('vote.confirm.editable');
  readonly sending = input(false);
  readonly failure = input<RequestFailure | null>(null);
  readonly back = output();
  readonly send = output();

  private readonly locale = inject(TranslocoService).getActiveLang();
  private readonly sendButton = viewChild.required<ElementRef<HTMLButtonElement>>('sendButton');

  protected readonly id = `vote-confirm-${String((nextId += 1))}`;
  private readonly summary = computed(() => summaryOf(this.answers()));
  protected readonly question = computed(() =>
    this.summary() === 'nonePossible' ? 'vote.confirm.nonePossible' : 'vote.confirm.ready',
  );
  protected readonly hint = computed(() =>
    this.summary() === 'noPreferred' ? 'vote.confirm.noPreferred' : 'vote.confirm.review',
  );
  protected readonly until = computed(() => longDate(this.deadline(), this.locale));
  protected readonly limited = computed<boolean>(() => waiting(this.failure()));

  /** Not while the vote is on its way: answers changed then would not be sent. */
  protected leave(): void {
    if (!this.sending()) this.back.emit();
  }

  constructor() {
    const opener = document.activeElement;
    afterNextRender(() => {
      this.sendButton().nativeElement.focus();
    });
    inject(DestroyRef).onDestroy(() => {
      // Once what it covered is no longer inert. A sent vote or a step being left keeps the opener
      // inert until it is still, or removes it: neither takes the focus back.
      queueMicrotask(() => {
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      });
    });
  }
}
