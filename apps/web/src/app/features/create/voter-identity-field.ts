import { Component, computed, model, signal } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';
import type { VoterIdentity } from '@qando/domain';
import { Unfold } from '../../shared/ui/motion';

@Component({
  selector: 'app-voter-identity-field',
  imports: [TranslocoPipe, Unfold],
  styleUrl: './voter-identity-field.scss',
  templateUrl: './voter-identity-field.html',
})
export class VoterIdentityField implements FormValueControl<VoterIdentity> {
  readonly value = model.required<VoterIdentity>();

  /** From the one that asks for least: each has a bar more than the one before. */
  protected readonly choices: readonly VoterIdentity[] = ['anonymous', 'named', 'verified'];
  protected readonly bars = [0, 1, 2];
  protected readonly chosenAt = computed<number>(() => this.choices.indexOf(this.value()));
  protected readonly meaningOpen = signal(false);
}
