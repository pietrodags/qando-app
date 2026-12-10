import {
  Directive,
  TemplateRef,
  ViewContainerRef,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';

/**
 * Makes what it is on again, from nothing, each time its number changes: a step of the wizard
 * keeps to itself a drag cut short or what is under the mouse.
 */
@Directive({ selector: '[appTake]' })
export class Take {
  readonly appTake = input.required<number>();

  constructor() {
    const place = inject(ViewContainerRef);
    const template = inject<TemplateRef<unknown>>(TemplateRef);
    effect(() => {
      this.appTake();
      untracked(() => {
        place.clear();
        place.createEmbeddedView(template);
      });
    });
  }
}
