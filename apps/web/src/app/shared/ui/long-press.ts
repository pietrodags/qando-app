import { DestroyRef, Directive, ElementRef, inject, output, signal } from '@angular/core';

export const HOLD_MS = 500;

const VIBRATION_MS = 30;

const MOVE_TOLERANCE_PX = 10;

/**
 * For touch screens (finger or pen; the mouse has the double-click). The click the browser sends
 * when the finger lifts after a long-press is swallowed. While the finger rests, the element has
 * the class `holding` and `--hold-duration`, for its stylesheet to draw progress.
 */
@Directive({
  selector: '[appLongPress]',
  exportAs: 'appLongPress',
  host: {
    '[class.holding]': 'holding()',
    '[style.--hold-duration]': 'holdDuration',
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'cancel()',
    '(pointercancel)': 'cancel()',
    '(pointerleave)': 'cancel()',
    '(contextmenu)': '$event.preventDefault()',
    '(keydown)': 'keyed()',
  },
})
export class LongPress {
  readonly longPress = output();

  private readonly resting = signal(false);
  /** A finger rests on the element, its long-press still to come. */
  readonly holding = this.resting.asReadonly();
  protected readonly holdDuration = `${String(HOLD_MS)}ms`;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private origin = { x: 0, y: 0 };
  private swallowNextClick = false;

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Capturing runs before the element's own click listeners, so the tap action never sees it.
    const onClick = (event: Event) => {
      if (!this.swallowNextClick) return;
      this.swallowNextClick = false;
      event.stopImmediatePropagation();
      event.preventDefault();
    };
    element.addEventListener('click', onClick, { capture: true });
    inject(DestroyRef).onDestroy(() => {
      element.removeEventListener('click', onClick, { capture: true });
      this.cancel();
    });
  }

  protected start(event: PointerEvent): void {
    // Some browsers send no click after a long-press: a new touch must not lose its own.
    this.swallowNextClick = false;
    if (event.pointerType === 'mouse') return;
    this.cancel();
    this.origin = { x: event.clientX, y: event.clientY };
    this.resting.set(true);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.resting.set(false);
      this.swallowNextClick = true;
      // Typed as always there, but Safari has no vibration.
      if ('vibrate' in navigator) navigator.vibrate(VIBRATION_MS);
      this.longPress.emit();
    }, HOLD_MS);
  }

  protected move(event: PointerEvent): void {
    const distance = Math.hypot(event.clientX - this.origin.x, event.clientY - this.origin.y);
    if (distance > MOVE_TOLERANCE_PX) this.cancel();
  }

  /** No click followed the long-press: the click of a key pressed on the element is the key's. */
  protected keyed(): void {
    this.swallowNextClick = false;
  }

  protected cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.resting.set(false);
  }
}
