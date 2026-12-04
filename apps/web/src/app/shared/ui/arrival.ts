import { Directive, ElementRef, inject, signal } from '@angular/core';

/**
 * On a page's card whose stylesheet makes it arrive (`arrival.card`, or `arrival.waiting` for a
 * page loading). Its class `arriving` goes at an `animationend`, which comes with reduced motion
 * too: the animations then last nothing (`_base.scss`).
 */
@Directive({
  selector: '[appArrival]',
  host: {
    // Written as the card is made, not with its bindings: the page may draw the card once before
    // they are first set.
    class: 'arriving',
    '[class.arriving]': 'arriving()',
    '(animationend)': 'ended($event)',
  },
})
export class Arrival {
  protected readonly arriving = signal(true);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected ended(event: Event): void {
    if (event.target !== this.host) return;
    if (this.host.getAnimations().length > 0) return;
    this.arriving.set(false);
  }
}
