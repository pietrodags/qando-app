import { Component, computed, model, signal } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { TranslocoPipe } from '@jsverse/transloco';
import type { VoterIdentity } from '@qando/domain';
import { Unfold } from '../../shared/ui/motion';
import { VoterLandscape } from './voter-landscape';

@Component({
  selector: 'app-voter-identity-field',
  imports: [TranslocoPipe, Unfold, VoterLandscape],
  styleUrl: './voter-identity-field.scss',
  templateUrl: './voter-identity-field.html',
})
export class VoterIdentityField implements FormValueControl<VoterIdentity> {
  readonly value = model.required<VoterIdentity>();

  /** From the one that asks for least: the landscape climbs as they do. */
  protected readonly choices: readonly VoterIdentity[] = ['anonymous', 'named', 'verified'];
  protected readonly chosenAt = computed<number>(() => this.choices.indexOf(this.value()));
  protected readonly asksOpen = signal(false);

  private readonly under = signal<number | null>(null);
  /** The way under the mouse, unless it is the one chosen, which does not answer to it. */
  protected readonly near = computed<number | null>(() =>
    this.under() === this.chosenAt() ? null : this.under(),
  );

  protected enter({ pointerType }: PointerEvent, place: number): void {
    // A finger is over a way only as it presses it, which already chooses it.
    if (pointerType !== 'touch') this.under.set(place);
  }

  protected leave(): void {
    this.under.set(null);
  }
}
