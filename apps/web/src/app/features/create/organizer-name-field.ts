import { Component, type ElementRef, computed, input, model, viewChild } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';
import { ORGANIZER_NAME_MAX_LENGTH, organizerNameProblem } from '@qando/domain';
import { CharacterLimit } from '../../shared/ui/character-limit';
import { ORGANIZER_NAME_SENTENCES } from '../../shared/ui/organizer-name-sentences';

@Component({
  selector: 'app-organizer-name-field',
  imports: [CharacterLimit, FormField, TranslocoPipe],
  styleUrl: './organizer-name-field.scss',
  host: { '[class.code]': "look() === 'code'" },
  templateUrl: './organizer-name-field.html',
})
export class OrganizerNameField {
  readonly name = model.required<string>();
  /** The name was refused when the event was to be sent; typing clears it. */
  readonly refused = model(false);

  /** `code` under a sign-in code, as its field. */
  readonly look = input<'step' | 'code'>('step');

  protected readonly field = form(this.name);
  protected readonly limit = ORGANIZER_NAME_MAX_LENGTH;

  /** Not the one of a name too long: `CharacterLimit` stops the field at the limit. */
  protected readonly sentences = [
    ORGANIZER_NAME_SENTENCES.NAME_MISSING,
    ORGANIZER_NAME_SENTENCES.NAME_TOO_SHORT,
  ];
  protected readonly said = computed<string | null>(() => {
    const problem = this.refused() ? organizerNameProblem(this.name()) : undefined;
    return problem ? ORGANIZER_NAME_SENTENCES[problem.code] : null;
  });

  private readonly fieldElement = viewChild<ElementRef<HTMLInputElement>>('input');

  focus(): void {
    this.fieldElement()?.nativeElement.focus();
  }
}
