import {
  Component,
  DestroyRef,
  type ElementRef,
  computed,
  effect,
  inject,
  model,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';
import { organizerNameEndpoint } from '@qando/contracts';
import {
  type DetailsProblem,
  ORGANIZER_NAME_MAX_LENGTH,
  organizerNameProblem,
} from '@qando/domain';
import { ApiClient } from '../../core/api/api-client';
import { Session } from '../../core/auth/session';
import { CharacterLimit } from '../../shared/ui/character-limit';

export interface ProposedName {
  readonly name: string;
  readonly email: string;
}

const SENTENCES: Record<Extract<DetailsProblem['code'], `NAME_${string}`>, string> = {
  NAME_MISSING: 'create.name.missing',
  NAME_TOO_SHORT: 'create.name.tooShort',
  NAME_TOO_LONG: 'create.name.tooLong',
};

/**
 * The holder empties a name proposed for an account that is no longer signed in (`proposed` gives
 * its email): the field then asks for the name of the account signed in.
 */
@Component({
  selector: 'app-organizer-name-field',
  imports: [CharacterLimit, FormField, TranslocoPipe],
  styleUrl: './organizer-name-field.scss',
  templateUrl: './organizer-name-field.html',
})
export class OrganizerNameField {
  private readonly session = inject(Session);
  private readonly api = inject(ApiClient);
  private readonly destroyRef = inject(DestroyRef);

  readonly name = model.required<string>();
  /** The name was refused when the event was to be sent; typing clears it. */
  readonly refused = model(false);
  /** The name the API proposes, just filled in for the organizer. */
  readonly proposed = output<ProposedName>();

  protected readonly field = form(this.name);
  protected readonly limit = ORGANIZER_NAME_MAX_LENGTH;

  /** Not the one of a name too long: `CharacterLimit` stops the field at the limit. */
  protected readonly sentences = [SENTENCES.NAME_MISSING, SENTENCES.NAME_TOO_SHORT];
  protected readonly said = computed<string | null>(() => {
    const problem = this.refused() ? organizerNameProblem(this.name()) : undefined;
    return problem ? SENTENCES[problem.code] : null;
  });

  private readonly input = viewChild<ElementRef<HTMLInputElement>>('input');
  private askedFor: string | null = null;

  constructor() {
    effect(() => {
      const account = this.session.account();
      if (!account || this.name() !== '' || account.email === this.askedFor) return;
      // The organizer is in the field, erasing a name to type another.
      if (this.typing()) return;
      this.askedFor = account.email;
      untracked(() => void this.propose(account.email));
    });
  }

  focus(): void {
    this.input()?.nativeElement.focus();
  }

  private typing(): boolean {
    const field = this.input()?.nativeElement;
    return field !== undefined && document.activeElement === field;
  }

  private async propose(email: string): Promise<void> {
    let proposed: string | null;
    try {
      ({ organizerName: proposed } = await this.api.send(organizerNameEndpoint, { params: {} }));
    } catch {
      // The organizer types the name, as when there is none to propose.
      return;
    }
    if (proposed === null || this.destroyRef.destroyed) return;
    if (this.session.account()?.email !== email || this.name() !== '') return;
    if (this.typing()) return;
    this.name.set(proposed);
    this.proposed.emit({ name: proposed, email });
  }
}
