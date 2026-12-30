import { Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { NOTE_MAX_LENGTH, type VoterIdentity } from '@qando/domain';
import { Unfold } from '../../shared/ui/motion';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { DeadlineField } from '../create/deadline-field';
import { VoterIdentityField } from '../create/voter-identity-field';
import { TypedText } from './typed-text';

export type Field = 'note' | 'email';

export interface FilledIn extends Readonly<Record<Field, string>> {
  /** `YYYY-MM-DD`. */
  readonly deadline: string;
  /** The days of its month to choose from, while their list is open. */
  readonly days: readonly number[];
  readonly voterIdentity: VoterIdentity;
  readonly noteOpen: boolean;
  readonly writing: Field | null;
  readonly sending: boolean;
}

export const BLANK: Omit<FilledIn, 'deadline'> = {
  days: [],
  voterIdentity: 'named',
  note: '',
  email: '',
  noteOpen: false,
  writing: null,
  sending: false,
};

/**
 * The wizard's last step as it is filled in and sent, drawn: the step itself would ask the
 * session who is signed in, and have the API email a code.
 */
@Component({
  selector: 'app-finish-form',
  imports: [DeadlineField, PrivacyLink, TranslocoPipe, TypedText, Unfold, VoterIdentityField],
  styleUrls: ['../create/wizard-finish.scss', './finish-form.scss'],
  templateUrl: './finish-form.html',
})
export class FinishForm {
  readonly filledIn = input.required<FilledIn>();

  protected readonly day = computed<number>(() => Number(this.filledIn().deadline.slice(8)));
  protected readonly noteMax = NOTE_MAX_LENGTH;
}
