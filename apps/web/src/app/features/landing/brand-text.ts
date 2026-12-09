import { Component, computed, input } from '@angular/core';

/** A text with the product's name in bold wherever it says it, but not inside an address. */
@Component({
  selector: 'app-brand-text',
  template: `@for (part of parts(); track $index) {
    @if ($odd) {
      <strong>{{ part }}</strong>
    } @else {
      <span>{{ part }}</span>
    }
  }`,
})
export class BrandText {
  readonly text = input.required<string>();

  /** The odd parts are the name. */
  protected readonly parts = computed<readonly string[]>(() =>
    this.text().split(/\b(qando)\b(?!\.\w)/),
  );
}
