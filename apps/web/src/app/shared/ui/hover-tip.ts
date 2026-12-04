import { DOCUMENT, DestroyRef, Directive, ElementRef, inject, signal } from '@angular/core';

/**
 * How long the tip stays once the mouse is over neither it nor its element, for the mouse to reach
 * it: a round element leaves its box's corners out, and the mouse crosses one on its way.
 */
export const TIP_LINGER_MS = 150;

/**
 * On an element a tooltip points at: whether its tip is `shown`, for the page to draw. Only the
 * mouse shows it: a touch would leave it under the finger. It can be hovered and dismissed, as
 * content shown on hover must: it stays while the mouse is over the tip, and goes with Escape.
 */
@Directive({
  selector: '[appHoverTip]',
  exportAs: 'appHoverTip',
  host: {
    '(pointerenter)': 'entered($event)',
    '(click)': 'hide()',
  },
})
export class HoverTip {
  private readonly showing = signal(false);
  readonly shown = this.showing.asReadonly();

  private readonly anchor = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private leaving: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const page = inject(DOCUMENT);
    const left = (event: PointerEvent): void => {
      if (!this.showing() || this.leaving !== null || this.holds(event.relatedTarget)) return;
      this.leaving = setTimeout(() => {
        this.hide();
      }, TIP_LINGER_MS);
    };
    const came = (event: PointerEvent): void => {
      if (this.holds(event.target)) this.stay();
    };
    const keyed = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') this.hide();
    };
    // Plain listeners, not host bindings: a pointer moving over the page costs no redrawing.
    const listening = new AbortController();
    const options = { signal: listening.signal };
    page.addEventListener('pointerout', left, options);
    page.addEventListener('pointerover', came, options);
    page.addEventListener('keydown', keyed, options);
    inject(DestroyRef).onDestroy(() => {
      listening.abort();
    });
  }

  protected entered(event: PointerEvent): void {
    if (event.pointerType === 'mouse') this.showing.set(true);
  }

  protected hide(): void {
    this.stay();
    this.showing.set(false);
  }

  private stay(): void {
    clearTimeout(this.leaving ?? undefined);
    this.leaving = null;
  }

  private holds(place: EventTarget | null): boolean {
    return (
      place instanceof Node &&
      (this.anchor.contains(place) ||
        (place instanceof Element && place.closest('[role="tooltip"]') !== null))
    );
  }
}
