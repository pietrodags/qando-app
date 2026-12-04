import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  type ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  type WritableSignal,
} from '@angular/core';
import { FormField, disabled, form } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { ManagedEvent, Option } from '@qando/contracts';
import { confirmationNotes, type ConfirmationNote } from '@qando/domain';
import type { RequestFailure } from '../../core/api/request-failure';
import { Dialog } from '../../shared/ui/dialog';
import { PageFocus } from '../../shared/ui/page-focus';
import { ScrollFold } from '../../shared/ui/scroll-fold';
import { NoticeBox, type NoticeLine } from '../create/notice-box';
import { OptionLabels } from '../results/option-labels';
import { optionInFull, zoneCity } from '../vote/display';
import { optionsLock, type OptionsLock } from './event-management';
import { ManageSection } from './manage-section';
import type { CarriedState } from '../../shared/ui/back-link';

@Component({
  selector: 'app-final-date',
  imports: [
    Dialog,
    FormField,
    ManageSection,
    NgTemplateOutlet,
    NoticeBox,
    RouterLink,
    ScrollFold,
    TranslocoPipe,
  ],
  styleUrl: './final-date.scss',
  templateUrl: './final-date.html',
})
export class FinalDate {
  protected readonly shownOptions = 6;
  readonly event = input.required<ManagedEvent>();
  readonly sending = input(false);
  readonly failure = input<RequestFailure | null>(null);
  readonly notice = input<FinalDateNotice | null>(null);
  /** What its links to the pages under the management page carry, for their arrow back. */
  readonly onward = input<CarriedState>({});
  /** The ID of the option to confirm. */
  readonly confirm = output<string>();

  private readonly transloco = inject(TranslocoService);
  private readonly locale = this.transloco.getActiveLang();
  protected readonly labels = inject(OptionLabels);

  /**
   * An option's ID, or `''` for none: radios hold text. A new read of the event (a vote, its
   * emails) keeps the organizer's choice while its option is still the event's; an untouched one
   * follows the event.
   */
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly chosen: WritableSignal<string> = linkedSignal<ManagedEvent, string>({
    source: () => this.event(),
    computation: (event, previous) => {
      const kept = previous?.value;
      return this.chosenByHand && event.options.some(({ id }) => id === kept)
        ? (kept ?? '')
        : firstChoice(event);
    },
  });
  /**
   * For the box to keep the chosen option in sight: the only recommended one may be below the
   * options shown, and confirming it unseen would surprise.
   */
  protected readonly chosenPlace = computed<number | null>(() => {
    const place = this.event().options.findIndex(({ id }) => id === this.chosen());
    return place === -1 ? null : place;
  });
  protected chosenByHand = false;
  protected readonly choice = form(this.chosen, (path) => {
    disabled(path, { when: () => this.sending() });
  });
  protected readonly shownNotice: WritableSignal<FinalDateNotice | null> = linkedSignal(() =>
    this.notice(),
  );
  protected readonly noticeLines = computed<readonly NoticeLine[]>(() => {
    const notice = this.shownNotice();
    if (notice === null) return [];
    const lead = notice === 'optionsChanged' ? 'notConfirmed' : 'notSaved';
    return [
      {
        lead: this.translate(`manage.choose.${lead}`),
        text: this.translate(`manage.choose.${notice}`),
      },
    ];
  });
  protected readonly editLock = computed<OptionsLock | null>(() => optionsLock(this.event()));
  protected readonly open: WritableSignal<boolean> = linkedSignal<FinalDateNotice | null, boolean>({
    source: () => this.notice(),
    computation: (notice, previous) => notice !== null || (previous?.value ?? false),
  });
  protected readonly asking = signal<Question | null>(null);
  protected readonly waitSeconds = computed<number>(() => {
    const failure = this.failure();
    return failure?.kind === 'limited' ? failure.seconds : 0;
  });
  /**
   * One dialog per question: asked again before the page removed the one just closed (Escape, then
   * Enter at once), it opens a new dialog, and the old one's late `close` event leaves it alone.
   */
  protected readonly questions = computed<readonly Question[]>(() => {
    const question = this.asking();
    return question === null ? [] : [question];
  });

  protected readonly recommended = computed<ReadonlySet<string>>(
    () => new Set(this.event().recommendedOptionIds),
  );
  /** "Madrid" when an option has a time and the browser is in another zone. */
  protected readonly zone = computed<string | null>(() => {
    const { options, confirmedOption, timeZone } = this.event();
    const timed = [...options, confirmedOption].some((option) => option?.time != null);
    return timed ? zoneCity(timeZone) : null;
  });

  private readonly choices = viewChild<ElementRef<HTMLElement>>('choices');
  private readonly confirmedHeading = viewChild<ElementRef<HTMLElement>>('confirmedHeading');
  private readonly pageFocus = inject(PageFocus);

  constructor() {
    // The organizer has just confirmed: the focus follows the choice, now gone, to the card,
    // unless the organizer put it elsewhere while the answer was on its way.
    let choosing = false;
    effect(() => {
      const heading = this.confirmedHeading();
      if (this.choices() !== undefined) choosing = true;
      if (heading === undefined || !choosing) return;
      choosing = false;
      this.pageFocus.moveTo(heading.nativeElement);
    });
  }

  protected inFull(option: Option): string {
    return optionInFull(option, this.locale, (key, params) =>
      this.transloco.translate(key, params),
    );
  }

  protected closeNotice(): void {
    this.shownNotice.set(null);
    // The focus went with the notice's cross: on to the options, to choose again.
    const options = this.choices()?.nativeElement;
    const option =
      options?.querySelector<HTMLInputElement>('input:checked') ??
      options?.querySelector<HTMLInputElement>('input');
    option?.focus();
  }

  /** Only while an option is chosen: the button waits for one. */
  protected tryConfirm(): void {
    const optionId = this.chosen();
    const question = this.questionFor(optionId);
    if (question === null) this.confirm.emit(optionId);
    else this.asking.set(question);
  }

  protected dismiss(question: Question): void {
    this.asking.update((current) => (current === question ? null : current));
  }

  protected accept(question: Question): void {
    this.confirm.emit(question.optionId);
  }

  private questionFor(optionId: string): Question | null {
    const event = this.event();
    const notes = confirmationNotes(event, optionId).map((note) => this.noteSaid(note, event));
    if (notes.length === 0) return null;
    const option = event.options.find(({ id }) => id === optionId);
    const date = option === undefined ? '' : this.withArticle(option);
    return { optionId, title: this.translate('manage.dialog.title', { date }), notes };
  }

  private noteSaid(note: ConfirmationNote, { options }: ManagedEvent): string {
    switch (note) {
      case 'no-votes':
        return this.translate('manage.dialog.noVotes');
      case 'nobody-can-attend':
        return this.translate('manage.dialog.nobodyCanAttend');
      case 'not-recommended': {
        const recommended = options.filter(({ id }) => this.recommended().has(id));
        return this.translate('manage.dialog.notRecommended', {
          count: recommended.length,
          dates: this.list(recommended.map((option) => this.withArticle(option))),
        });
      }
      case 'open':
        return this.translate('manage.dialog.open');
      case 'open-no-votes':
        return this.translate('manage.dialog.openNoVotes');
    }
  }

  /** "el viernes 10 de julio", "del lunes 6 al viernes 10 de julio". */
  private withArticle(option: Option): string {
    return this.translate(`manage.dateWithArticle.${option.dates.kind}`, {
      date: this.labels.plain(option),
    });
  }

  private list(items: string[]): string {
    return new Intl.ListFormat(this.locale, { type: 'conjunction' }).format(items);
  }

  private translate(key: string, params: Record<string, unknown> = {}): string {
    return this.transloco.translate(key, params);
  }
}

/**
 * `optionsChanged`: a confirmation was not made, as the options were replaced since the page read
 * them; the other two: the options saved in the editor were not (`OptionsSave`).
 */
export type FinalDateNotice = 'optionsChanged' | 'votedMeanwhile' | 'optionsOutdated';

interface Question {
  readonly optionId: string;
  readonly title: string;
  /** Catalogue markup (bold lead-ins) around generated dates: never the organizer's text. */
  readonly notes: readonly string[];
}

function firstChoice({ recommendedOptionIds }: ManagedEvent): string {
  return recommendedOptionIds.length === 1 ? (recommendedOptionIds[0] ?? '') : '';
}
