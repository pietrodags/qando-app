import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';
import { px } from './lens-pose';

/**
 * As the page scrolls, what is in it fades before it goes by under the logo or the account's
 * icon. It asks of its styles the mixin `clear-corners`, and to be as wide as the screen.
 */
@Directive({ selector: '[appClearCorners]' })
export class ClearCorners {
  /**
   * How near the top of the screen it starts, in pixels, once any of it may be under a corner: by
   * default, as the page's header ends.
   */
  readonly from = input<number>(60);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const listening = new AbortController();
    afterNextRender(() => {
      const options = { passive: true, signal: listening.signal };
      window.addEventListener('scroll', this.clear, options);
      window.addEventListener('resize', this.clear, options);
      this.clear();
    });
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
    });
  }

  private readonly clear = (): void => {
    const { top, bottom } = this.host.getBoundingClientRect();
    const under = top < this.from() && bottom > 0;
    this.host.classList.toggle('under', under);
    if (under) this.host.style.setProperty('--up', px(-top));
  };
}
