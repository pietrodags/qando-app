import {
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  type WritableSignal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Dialog } from '../../shared/ui/dialog';
import { HoverTip } from '../../shared/ui/hover-tip';
import { Tooltip } from '../../shared/ui/tooltip';
import { EventManagement, type Management } from './event-management';

/** Told apart by identity: asked again, it is a new one. */
type Question = object;

@Component({
  selector: 'app-cancel-event',
  imports: [Dialog, HoverTip, Tooltip, TranslocoPipe],
  styleUrl: './cancel-event.scss',
  templateUrl: './cancel-event.html',
})
export class CancelEvent {
  readonly eventId = input.required<string>();
  readonly title = input.required<string>();
  readonly changed = output<Management>();

  private readonly management = inject(EventManagement);
  private readonly destroyRef = inject(DestroyRef);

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
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  protected readonly sending: WritableSignal<boolean> = linkedSignal<string, boolean>({
    source: () => this.eventId(),
    computation: () => false,
  });
  protected readonly failed: WritableSignal<boolean> = linkedSignal<string, boolean>({
    source: () => this.eventId(),
    computation: () => false,
  });

  protected ask(): void {
    this.asking.set({});
  }

  protected dismiss(question: Question): void {
    this.asking.update((current) => (current === question ? null : current));
  }

  protected async cancel(): Promise<void> {
    const eventId = this.eventId();
    // The page may have moved to another event meanwhile (back or forward in the history), or left:
    // the answer is not its own.
    const current = () => !this.destroyRef.destroyed && this.eventId() === eventId;
    this.sending.set(true);
    this.failed.set(false);
    try {
      const answer = await this.management.cancel(eventId);
      if (current()) this.changed.emit(answer);
    } catch {
      if (current()) this.failed.set(true);
    } finally {
      if (current()) this.sending.set(false);
    }
  }
}
