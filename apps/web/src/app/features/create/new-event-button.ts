import { Component, type WritableSignal, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Dialog } from '../../shared/ui/dialog';
import { forgetDraft, halfMadeEvent } from './wizard-draft';

type Question = object;

/** A button, not a link: it may delete what the wizard holds. */
@Component({
  selector: 'app-new-event-button',
  imports: [Dialog, TranslocoPipe],
  styleUrl: './new-event-button.scss',
  templateUrl: './new-event-button.html',
})
export class NewEventButton {
  private readonly router = inject(Router);
  /** The event half made, as the page opens: nothing changes it while it is open. */
  protected readonly halfMade = halfMadeEvent();

  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  private readonly asking: WritableSignal<Question | null> = signal<Question | null>(null);
  /** One dialog per question, so a late `close` of the one just closed leaves a new one alone. */
  protected readonly questions = computed<readonly Question[]>(() => {
    const question = this.asking();
    return question === null ? [] : [question];
  });

  protected press(): void {
    // A draft with nothing half made may still hold the step or the month it was left on: the
    // wizard opens empty.
    if (this.halfMade === null) this.startAnother();
    else this.asking.set({});
  }

  protected dismiss(question: Question): void {
    this.asking.update((current) => (current === question ? null : current));
  }

  protected goOn(): void {
    // Stryker disable next-line StringLiteral: an empty address is the home page too.
    void this.router.navigateByUrl('/');
  }

  protected startAnother(): void {
    forgetDraft();
    this.goOn();
  }
}
