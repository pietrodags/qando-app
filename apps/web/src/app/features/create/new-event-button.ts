import { Component, type WritableSignal, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Dialog } from '../../shared/ui/dialog';
import { forgetDraft, halfMadeEvent } from './wizard-draft';

/** One asking of the question: asked again, it is a new one. */
type Question = object;

/**
 * The round "+" that opens the creation wizard, at the foot of "Mis eventos": a button, as it may
 * delete what the wizard holds. With an event half made in this tab's wizard (anything written or
 * chosen in any step, `halfMadeEvent`) it asks first, naming it by its title or else as "Tu
 * evento": "Acabarlo" opens the wizard where it was left, "Empezar otro" deletes what was done and
 * opens it empty, and closing the question (Escape, a tap on the scrim, back on a phone) stays on
 * the page with the event kept. With nothing half made it opens the wizard empty at once, whatever
 * step or month a draft was left on.
 */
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

  /** The question on screen, if any. */
  // Typed on the field: what the template reads keeps its type whatever a mutant does inside.
  private readonly asking: WritableSignal<Question | null> = signal<Question | null>(null);
  /** One dialog per question, so a late `close` of the one just closed leaves a new one alone. */
  protected readonly questions = computed<readonly Question[]>(() => {
    const question = this.asking();
    return question === null ? [] : [question];
  });

  protected press(): void {
    if (this.halfMade === null) this.startAnother();
    else this.asking.set({});
  }

  /** The question was closed: unless another one was asked since. */
  protected dismiss(question: Question): void {
    this.asking.update((current) => (current === question ? null : current));
  }

  /** "Acabarlo": the wizard as it was left. */
  protected goOn(): void {
    // Stryker disable next-line StringLiteral: an empty address is the home page too.
    void this.router.navigateByUrl('/');
  }

  /** "Empezar otro", or the "+" with nothing half made: the wizard empty, what was done deleted. */
  protected startAnother(): void {
    forgetDraft();
    this.goOn();
  }
}
