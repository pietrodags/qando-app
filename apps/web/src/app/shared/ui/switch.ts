import { Component, input, output } from '@angular/core';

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
          (change)="press(box)"
        />
        <span class="thumb"></span>
      </span>
    </label>
  `,
})
export class Switch {
  readonly on = input.required<boolean>();
  /** The name screen readers hear, for a switch that shows none in words. */
  readonly label = input<string>();
  /** A press, with the state it asks for: the switch shows it only once `on` does. */
  readonly pressed = output<boolean>();

  protected press(box: HTMLInputElement): void {
    const wanted = box.checked;
    // The box has turned itself; `on` alone turns it, and a page may refuse the press.
    box.checked = this.on();
    this.pressed.emit(wanted);
  }
}
