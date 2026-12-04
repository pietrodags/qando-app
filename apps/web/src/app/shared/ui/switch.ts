import { Component, input, model } from '@angular/core';

/** A switch with its name before it: `<app-switch [(on)]="times">Horario</app-switch>`. */
@Component({
  selector: 'app-switch',
  styleUrl: './switch.scss',
  template: `
    <label>
      <span><ng-content /></span>
      <span class="track">
        <input
          #box
          type="checkbox"
          role="switch"
          [attr.aria-label]="label()"
          [checked]="on()"
          (change)="on.set(box.checked)"
        />
        <span class="thumb"></span>
      </span>
    </label>
  `,
})
export class Switch {
  readonly on = model.required<boolean>();
  /** The name screen readers hear, for a switch that shows none in words. */
  readonly label = input<string>();
}
