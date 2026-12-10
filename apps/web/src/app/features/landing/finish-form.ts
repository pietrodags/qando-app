import { Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { NOTE_MAX_LENGTH } from '@qando/domain';
import { Unfold } from '../../shared/ui/motion';
import { PrivacyLink } from '../../shared/ui/privacy-link';
import { Switch } from '../../shared/ui/switch';
import { DeadlineField } from '../create/deadline-field';
import { TypedText } from './typed-text';

export type Field = 'note' | 'name' | 'email';

export interface FilledIn extends Readonly<Record<Field, string>> {
  readonly noteOpen: boolean;
  readonly writing: Field | null;
  readonly sending: boolean;
}

export const BLANK: FilledIn = {
  note: '',
  name: '',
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
  imports: [DeadlineField, PrivacyLink, Switch, TranslocoPipe, TypedText, Unfold],
  styleUrls: ['../create/wizard-finish.scss', './finish-form.scss'],
  templateUrl: './finish-form.html',
})
export class FinishForm {
  readonly filledIn = input.required<FilledIn>();
  /** `YYYY-MM-DD`. */
  readonly deadline = input.required<string>();

  protected readonly noteMax = NOTE_MAX_LENGTH;
}
