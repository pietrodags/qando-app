import { Component, input } from '@angular/core';
import { WavesBackground } from '../../core/layout/waves-background/waves-background';

/** The app's background in sand, turned green, the lowest ribbons first, as `green` says. */
@Component({
  selector: 'app-landing-waves',
  imports: [WavesBackground],
  styleUrl: './landing-waves.scss',
  template: `<app-waves-background [alwaysMoving]="true" [style.--green]="green()" />`,
})
export class LandingWaves {
  /** From 0 to 1. */
  readonly green = input.required<number>();
}
