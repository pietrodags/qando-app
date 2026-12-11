import { Component, type ElementRef, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-plus-button',
  styleUrl: './plus-button.scss',
  template: `<button
    #button
    type="button"
    class="adder"
    [attr.aria-label]="label()"
    [attr.aria-pressed]="pressed()"
    (click)="toggled.emit()"
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <!-- Heroicons outline: plus -->
      <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 12h-15" />
      <path class="upright" stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15" />
    </svg>
  </button>`,
})
export class PlusButton {
  readonly label = input.required<string>();
  /** Drawn as a "−" then. */
  readonly pressed = input.required<boolean>();
  readonly toggled = output();

  readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
}
