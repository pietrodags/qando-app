import { Component, computed, input } from '@angular/core';
import { HOLD_MS } from './long-press';
import { TopLayer } from './top-layer';

/**
 * The ring of a finger resting on `anchor` for a long-press: the page draws it while the finger
 * rests (`LongPress.holding`). `--hold-ring-radius` rounds its corners.
 */
@Component({
  selector: 'app-hold-ring',
  hostDirectives: [TopLayer],
  host: {
    'aria-hidden': 'true',
    '[style.--hold-duration]': 'duration',
    '[style.inset-block-start.px]': 'box().top',
    '[style.inset-inline-start.px]': 'box().left',
    '[style.inline-size.px]': 'box().width',
    '[style.block-size.px]': 'box().height',
  },
  template: '',
  styleUrl: './hold-ring.scss',
})
export class HoldRing {
  readonly anchor = input.required<Element>();

  protected readonly duration = `${String(HOLD_MS)}ms`;
  protected readonly box = computed<DOMRect>(() => {
    const anchor = this.anchor();
    const { left, top, width, height } = anchor.getBoundingClientRect();
    const page = anchor.ownerDocument.documentElement.getBoundingClientRect();
    // From the page's left edge, not the window's: the room the page keeps for its scrollbars moves
    // in the corner that what is drawn over the page is placed from.
    return new DOMRect(left - page.left, top, width, height);
  });
}
