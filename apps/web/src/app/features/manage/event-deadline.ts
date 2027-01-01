import {
  Component,
  DestroyRef,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
  type WritableSignal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import type { ManagedEvent } from '@qando/contracts/management';
import { closesAfterFirstOption, firstOptionDay, suggestedDeadline } from '@qando/domain';
import { type CalendarWords, calendarWords } from '../../shared/ui/calendar-words';
import { Dialog } from '../../shared/ui/dialog';
import { Unfold } from '../../shared/ui/motion';
import { PageFocus } from '../../shared/ui/page-focus';
import { Toaster } from '../../shared/ui/toast';
import { DeadlineField } from '../create/deadline-field';
import { today } from '../create/today';
import { EventManagement, type Management } from './event-management';
import { ManageSection } from './manage-section';

type Action = 'save' | 'reopen' | 'close';

type Question = object;

let nextHelpId = 0;

@Component({
  selector: 'app-event-deadline',
  imports: [DeadlineField, Dialog, ManageSection, TranslocoPipe, Unfold],
  styleUrl: './event-deadline.scss',
  templateUrl: './event-deadline.html',
})
export class EventDeadline {
  readonly eventId = input.required<string>();
  readonly event = input.required<ManagedEvent>();
  readonly changed = output<Management>();

  private readonly management = inject(EventManagement);
  private readonly transloco = inject(TranslocoService);
  private readonly toaster = inject(Toaster);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly pageFocus = inject(PageFocus);
  private readonly words: CalendarWords = calendarWords(this.transloco.getActiveLang());

  protected readonly helpId = `deadline-help-${String((nextHelpId += 1))}`;

  /** Once a date is confirmed, the event as it was before, which the section shows as it folds. */
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly voting: WritableSignal<ManagedEvent> = linkedSignal<
    ManagedEvent,
    ManagedEvent
  >({
    source: () => this.event(),
    computation: (event, previous) =>
      event.state === 'confirmed' && previous !== undefined ? previous.value : event,
  });

  /**
   * A new read of the event (its emails, a vote) keeps the organizer's choice while its deadline
   * and its state stay; a change made elsewhere replaces it.
   */
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly chosen: WritableSignal<string> = linkedSignal<ManagedEvent, string>({
    source: () => this.voting(),
    computation: (event, previous) => {
      const kept =
        previous?.source.deadline === event.deadline && previous.source.state === event.state;
      return kept ? previous.value : startingDay(event);
    },
  });
  protected readonly afterFirst = computed<{ weekday: string; day: string } | null>(() => {
    const { options, timeZone } = this.voting();
    const first = firstOptionDay(options);
    if (first === null || !closesAfterFirstOption(this.chosen(), options)) return null;
    return {
      weekday: this.words.weekday(first),
      day: this.words.dayOfMonth(first, today(timeZone)),
    };
  });

  protected readonly sending: WritableSignal<Action | null> = linkedSignal<string, Action | null>({
    source: () => this.eventId(),
    computation: () => null,
  });
  protected readonly failed: WritableSignal<Action | null> = linkedSignal<string, Action | null>({
    source: () => this.eventId(),
    computation: () => null,
  });
  private readonly asking: WritableSignal<Question | null> = linkedSignal<string, Question | null>({
    source: () => this.eventId(),
    computation: () => null,
  });
  /**
   * One dialog per question: asked again before the page removed the one just closed (Escape, then
   * Enter at once), it opens a new dialog, and the old one's late `close` event leaves it alone.
   */
  protected readonly questions = computed<readonly Question[]>(() => {
    const question = this.asking();
    return question === null ? [] : [question];
  });

  private readonly mainButton = viewChild<ElementRef<HTMLButtonElement>>('main');

  protected change(): void {
    const { state, timeZone } = this.voting();
    const action = state === 'closed' ? 'reopen' : 'save';
    const first = today(timeZone);
    // A day that became yesterday at midnight while the page was open: the API would refuse it, and
    // every retry with it.
    if (this.chosen() < first) this.chosen.set(first);
    const deadline = this.chosen();
    void this.send(action, (eventId) => this.management.changeDeadline(eventId, deadline));
  }

  protected ask(): void {
    this.asking.set({});
  }

  protected dismiss(question: Question): void {
    this.asking.update((current) => (current === question ? null : current));
  }

  protected close(): void {
    void this.send('close', (eventId) => this.management.closeVoting(eventId));
  }

  private async send(
    action: Action,
    request: (eventId: string) => Promise<Management>,
  ): Promise<void> {
    const eventId = this.eventId();
    // The page may have moved to another event meanwhile (back or forward in the history), or left:
    // the answer is not its own.
    const current = () => !this.destroyRef.destroyed && this.eventId() === eventId;
    this.sending.set(action);
    this.failed.set(null);
    try {
      const answer = await request(eventId);
      if (!current()) return;
      this.changed.emit(answer);
      if (answer.kind === 'managed') this.tell(action, answer.event);
    } catch {
      if (current()) this.failed.set(action);
    } finally {
      if (current()) this.sending.set(null);
    }
  }

  private tell(action: Action, { state, deadline, timeZone }: ManagedEvent): void {
    if (action === 'close') {
      // "Cerrar votación" is gone with the answer: the focus goes on to "Reabrir votación", once
      // drawn.
      afterNextRender(
        () => {
          this.pageFocus.moveTo(this.mainButton()?.nativeElement);
        },
        { injector: this.injector },
      );
    } else if (state === 'open') {
      const day = this.words.dayOfMonth(deadline, today(timeZone));
      const key = action === 'save' ? 'manage.deadline.saved' : 'manage.deadline.reopened';
      this.toaster.show(this.transloco.translate(key, { day }));
    }
  }
}

function startingDay({ state, deadline, options, timeZone }: ManagedEvent): string {
  return state === 'closed' ? suggestedDeadline(options, today(timeZone)) : deadline;
}
