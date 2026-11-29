import { Directive, ElementRef, inject, signal } from '@angular/core';

/**
 * On a page's card, whose stylesheet makes it arrive (`arrival.card`, or `arrival.waiting` for
 * "Cargando…"): the card has the class `arriving` from its first frame on the page, so that it
 * is never drawn whole before it fades in, and loses it once its own animations have all ended
 * (the last one keeps it until its last piece has come): what changes in it afterwards does not
 * arrive again. Put on the page again, it arrives again. With reduced motion its animations last
 * nothing and it has arrived at once.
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
    // A piece's own animation ends inside it: the card's go on.
    if (event.target !== this.host) return;
    // A browser that cannot list them has nothing to wait for.
    if ('getAnimations' in this.host && this.host.getAnimations().length > 0) return;
    this.arriving.set(false);
  }
}
