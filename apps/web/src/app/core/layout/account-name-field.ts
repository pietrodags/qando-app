import {
  Component,
  DestroyRef,
  type ElementRef,
  type WritableSignal,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, readonly, validate } from '@angular/forms/signals';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ORGANIZER_NAME_MAX_LENGTH, organizerNameProblem } from '@qando/domain';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { Unfold } from '../../shared/ui/motion';
import { ORGANIZER_NAME_SENTENCES } from '../../shared/ui/organizer-name-sentences';
import { Toaster } from '../../shared/ui/toast';
import { Session } from '../auth/session';

const NOT_SAVED = 'accountName.notSaved';

@Component({
  selector: 'app-account-name-field',
  imports: [CharacterLimit, FormField, FormRoot, TranslocoPipe, Unfold],
  styleUrl: './account-name-field.scss',
  templateUrl: './account-name-field.html',
  host: { '(keydown.escape)': 'leave($event)' },
})
export class AccountNameField {
  /** The account's; empty while it has none. */
  readonly name = input.required<string>();
  /** The name was saved, or left as it was: the holder removes the field. */
  readonly closed = output();

  private readonly session = inject(Session);
  private readonly toaster = inject(Toaster);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** A name changed elsewhere meanwhile does not replace the one being typed. */
  private readonly typed: WritableSignal<string> = linkedSignal<string, string>({
    source: this.name,
    computation: (name, previous) => previous?.value ?? name,
  });
  protected readonly field = form(
    this.typed,
    (path) => {
      validate(path, ({ value }) => {
        const problem = organizerNameProblem(value());
        return problem ? { kind: problem.code } : null;
      });
      readonly(path, { when: ({ state }) => state.submitting() });
    },
    {
      submission: {
        action: () => this.save(),
        onInvalid: () => {
          this.refused.set(true);
          this.input().nativeElement.focus();
        },
      },
    },
  );
  protected readonly limit = ORGANIZER_NAME_MAX_LENGTH;
  protected readonly saving = computed<boolean>(() => this.field().submitting());

  protected readonly refused = signal(false);
  private readonly notSaved = signal(false);
  /** A name not saved may have been, its answer lost: the one shown is then sent as any other. */
  private mayHaveChanged = false;
  protected readonly said = computed<string | null>(() => {
    if (this.notSaved()) return NOT_SAVED;
    const problem = this.refused() ? organizerNameProblem(this.typed()) : undefined;
    return problem ? ORGANIZER_NAME_SENTENCES[problem.code] : null;
  });

  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  constructor() {
    afterNextRender(() => {
      const field = this.input().nativeElement;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    });
  }

  protected edited(): void {
    this.refused.set(false);
    this.notSaved.set(false);
  }

  /** The menu hears it only while the name is being saved, and then closes. */
  protected leave(event: Event): void {
    if (this.saving()) return;
    event.stopPropagation();
    this.closed.emit();
  }

  private async save(): Promise<undefined> {
    const name = this.typed().trim();
    if (name === this.name() && !this.mayHaveChanged) {
      this.closed.emit();
      return;
    }
    this.notSaved.set(false);
    let changed: boolean;
    try {
      changed = await this.session.changeName(name);
    } catch {
      this.mayHaveChanged = true;
      // The menu may have closed meanwhile: nothing else would tell it.
      if (this.destroyRef.destroyed) this.tell(NOT_SAVED);
      else this.notSaved.set(true);
      return;
    }
    if (!changed) this.tell('accountName.sessionExpired');
    else if (!this.destroyRef.destroyed) this.closed.emit();
  }

  private tell(sentence: string): void {
    this.toaster.show(this.transloco.translate(sentence));
  }
}
