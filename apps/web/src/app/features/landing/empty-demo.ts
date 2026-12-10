import { Component, forwardRef, input } from '@angular/core';
import { Demo } from './demo-card';

/** The card of a step whose demo is yet to be built. */
@Component({
  selector: 'app-empty-demo',
  styleUrl: './empty-demo.scss',
  template: `<p class="question">{{ question() }}</p>
    <div class="well"></div>`,
  providers: [{ provide: Demo, useExisting: forwardRef(() => EmptyDemo) }],
})
export class EmptyDemo extends Demo {
  readonly question = input.required<string>();

  override reset(): void {
    // Always as it starts.
  }

  override play(): Promise<void> {
    return new Promise(() => undefined);
  }
}
