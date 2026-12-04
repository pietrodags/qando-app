import { Component, ElementRef, afterRenderEffect, inject, input } from '@angular/core';

/**
 * A box that shows what it is given, with a stem pointing at an element:
 * `<app-tooltip [anchor]="day">09:00 • 18:15</app-tooltip>`. Above or below the anchor it centres
 * itself on it but stays, sideways, inside the part shown of its container (the nearest positioned
 * ancestor, which may scroll), and the stem follows the anchor. Showing and hiding it is the
 * page's: it is shown while it is in the page.
 */
@Component({
  selector: 'app-tooltip',
  template: '<ng-content />',
  styleUrl: './tooltip.scss',
  host: {
    role: 'tooltip',
    '[class.below]': "placement() === 'below'",
    '[class.start]': "placement() === 'start'",
  },
})
export class Tooltip {
  readonly anchor = input.required<HTMLElement>();
  /**
   * Below it, or before it on its line (`start`, on its left), where above would cover what the
   * page needs seen.
   */
  readonly placement = input<'above' | 'below' | 'start'>('above');

  private readonly tooltip = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // Watched while it points at an anchor: its container, whose scroll moves the part shown that
    // bounds it sideways; and the sizes of its container, of what holds the anchor, which may
    // change width with the container unchanged (a name beside the anchor whose typeface arrives
    // late), and of itself, as its own text may too, which moves its edge off the anchor before
    // it. Any of them places it again at once. Older browsers without the watch on sizes place it
    // again only when something is drawn again.
    afterRenderEffect((onCleanup) => {
      const anchor = this.anchor();
      const container = this.container();
      const place = (): void => {
        this.placeOnAnchor();
      };
      container.addEventListener('scroll', place, { passive: true });
      const watch = 'ResizeObserver' in window ? new ResizeObserver(place) : null;
      for (const element of [container, anchor.parentElement ?? container, this.tooltip]) {
        watch?.observe(element);
      }
      onCleanup(() => {
        container.removeEventListener('scroll', place);
        watch?.disconnect();
      });
    });
    afterRenderEffect(() => {
      this.placeOnAnchor();
    });
  }

  private placeOnAnchor(): void {
    const anchor = this.anchor().getBoundingClientRect();
    const container = this.container();
    const box = container.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = this.tooltip;
    // The anchor's place among what the container holds, from its inner corner: a container
    // scrolled down shows it higher than it sits there.
    const anchorLeft = anchor.left - box.left - container.clientLeft + container.scrollLeft;
    const anchorTop = anchor.top - box.top - container.clientTop + container.scrollTop;
    const placement = this.placement();
    if (placement === 'start') {
      this.place(anchorLeft - width, anchorTop + anchor.height / 2 - height / 2);
      return;
    }
    const centre = anchorLeft + anchor.width / 2;
    // Inside the part shown, which starts as far in as the container is scrolled.
    const shown = container.scrollLeft;
    const left = Math.max(
      shown,
      Math.min(centre - width / 2, shown + container.clientWidth - width),
    );
    this.place(left, placement === 'above' ? anchorTop - height : anchorTop + anchor.height);
    this.tooltip.style.setProperty('--stem-left', `${String(centre - left)}px`);
  }

  private place(left: number, top: number): void {
    this.tooltip.style.left = `${String(left)}px`;
    this.tooltip.style.top = `${String(top)}px`;
  }

  private container(): HTMLElement {
    const parent = this.tooltip.offsetParent ?? this.tooltip.parentElement;
    return parent instanceof HTMLElement ? parent : document.body;
  }
}
