import { Component, type WritableSignal, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Dialog } from '../../shared/ui/dialog';
import { type HalfMadeEvent, WizardDrafts } from './wizard-draft';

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
  private readonly drafts = inject(WizardDrafts);
  protected readonly halfMade = computed<HalfMadeEvent | null>(() => this.drafts.halfMade());

  private readonly asking: WritableSignal<Question | null> = signal<Question | null>(null);
  /** One dialog per question, so a late `close` of the one just closed leaves a new one alone. */
  protected readonly questions = computed<readonly Question[]>(() => {
    const question = this.asking();
    return question === null ? [] : [question];
  });

  protected press(): void {
    // A draft with nothing half made may still hold a month, a name typed or an event created: the
    // wizard opens empty.
    if (this.halfMade() === null) this.startAnother();
    else this.asking.set({});
  }

  protected dismiss(question: Question): void {
    this.asking.update((current) => (current === question ? null : current));
  }

  protected goOn(): void {
    void this.router.navigateByUrl('/new');
  }

  protected startAnother(): void {
    this.drafts.forget();
    this.goOn();
  }
}
