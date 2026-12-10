import { Component, input } from '@angular/core';

/** What a demo's hand types in a field: the field is drawn, and so is its caret. */
@Component({
  selector: 'app-typed-text',
  styleUrl: './typed-text.scss',
  template: `<span class="typed">{{ text() }}</span
    ><span class="caret" [class.blinking]="writing()"></span>`,
})
export class TypedText {
  readonly text = input.required<string>();
  readonly writing = input.required<boolean>();
}
