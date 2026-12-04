import { DestroyRef, Directive, inject, input, output } from '@angular/core';

export const REPEAT_DELAY_MS = 400;

export const REPEAT_EVERY_MS = 200;

/**
 * Fires on a pointer's press and while it is held, and once per press of the keyboard or of
 * assistive technology: the element needs no click handler of its own.
 */
@Directive({
  selector: '[appHoldRepeat]',
  host: {
    '(pointerdown)': 'start($event)',
    '(pointerup)': 'stop()',
    '(pointercancel)': 'stop()',
    '(pointerleave)': 'stop()',
    '(window:blur)': 'stop()',
    '(click)': 'clicked($event)',
  },
})
export class HoldRepeat {
  readonly appHoldRepeat = output();
  /**
   * While it answers false a press fires once, when it ends on the element: for an action that must
   * not run before the pointer lifts, such as leaving the page. A function, asked at each press and
   * before each repeat: the action itself may change the answer, and a busy page is not drawn again
   * between two repeats.
   */
  readonly repeatWhile = input<() => boolean>(() => true);

  /** The pointer's press under way has fired already, so the click that ends it does not count. */
  private fired = false;
  private delay: ReturnType<typeof setTimeout> | undefined;
  private repeat: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stop();
    });
  }

  protected start(event: PointerEvent): void {
    this.stop();
    this.fired = false;
    if (event.button !== 0 || !this.repeats()) return;
    this.fired = true;
    this.appHoldRepeat.emit();
    this.delay = setTimeout(() => {
      this.repeat = setInterval(() => {
        this.again();
      }, REPEAT_EVERY_MS);
      this.again();
    }, REPEAT_DELAY_MS);
  }

  private again(): void {
    if (this.repeats()) this.appHoldRepeat.emit();
    else this.stop();
  }

  private repeats(): boolean {
    return this.repeatWhile()();
  }

  protected stop(): void {
    clearTimeout(this.delay);
    clearInterval(this.repeat);
  }

  /** A click made by a pointer counts its presses (0 without one): its press may have fired. */
  protected clicked(event: MouseEvent): void {
    if (event.detail === 0 || !this.fired) this.appHoldRepeat.emit();
  }
}
