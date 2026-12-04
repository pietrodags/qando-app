import { Directive, output } from '@angular/core';

const START_PX = 10;

const FLING_PX_PER_MS = 0.4;

const FLING_WINDOW_MS = 100;

export interface SlideEnd {
  /**
   * How far sideways the finger lifted from where it was put down, in pixels, negative to the left;
   * 0 when given up.
   */
  readonly by: number;
  /**
   * The way the finger was moving fast sideways when it lifted: `-1` to the left, `1` to the right,
   * `0` when it was not (or the slide was given up).
   */
  readonly flung: -1 | 0 | 1;
}

/**
 * A finger's slide sideways over the element. It begins once the finger has moved more than
 * `START_PX` from where it was put down, more sideways than up or down; a finger that goes up or
 * down first is the browser's, to scroll with, wherever it goes later. A slide the browser takes
 * away, or that a second finger joins, ends with `slid` at 0, not flung: back where it began.
 */
@Directive({
  selector: '[appSideSlide]',
  host: {
    '[style.touch-action]': '"pan-y pinch-zoom"',
    '(touchstart)': 'putDown($event)',
    '(touchmove)': 'moved($event)',
    '(touchend)': 'lifted($event)',
    '(touchcancel)': 'giveUp()',
  },
})
export class SideSlide {
  /**
   * On each move of the slide: how far sideways the finger is from where it was put down, in
   * pixels, negative to the left.
   */
  readonly sliding = output<number>();
  readonly slid = output<SlideEnd>();

  private finger: Finger | null = null;

  protected putDown(event: TouchEvent): void {
    this.giveUp();
    const [touch] = event.touches;
    if (event.touches.length !== 1 || !touch) return;
    this.finger = { x: touch.clientX, y: touch.clientY, by: 0, sliding: false, moves: [] };
  }

  protected moved(event: TouchEvent): void {
    // A second finger may land outside the element, where its touchstart is never heard: the
    // first finger's move still counts every finger on the screen.
    if (event.touches.length !== 1) {
      this.giveUp();
      return;
    }
    const finger = this.finger;
    const [touch] = event.touches;
    if (!finger || !touch) return;
    const across = touch.clientX - finger.x;
    const down = touch.clientY - finger.y;
    if (!finger.sliding) {
      // Something inside the element has kept the move from the browser (a drag of its own): the
      // touch is left alone until it ends.
      if (event.defaultPrevented) {
        this.finger = null;
        return;
      }
      if (Math.hypot(across, down) <= START_PX) return;
      if (Math.abs(across) <= Math.abs(down)) {
        this.finger = null;
        return;
      }
      finger.sliding = true;
    }
    event.preventDefault();
    finger.by = across;
    finger.moves.push({ x: touch.clientX, at: event.timeStamp });
    this.sliding.emit(across);
  }

  protected lifted(event: TouchEvent): void {
    const finger = this.finger;
    this.finger = null;
    if (finger?.sliding)
      this.slid.emit({ by: finger.by, flung: flungWay(finger, event.timeStamp) });
  }

  protected giveUp(): void {
    const sliding = this.finger?.sliding === true;
    this.finger = null;
    if (sliding) this.slid.emit({ by: 0, flung: 0 });
  }
}

/**
 * The way a finger lifted at `liftedAt` was moving fast sideways: from its first move within
 * `FLING_WINDOW_MS` of the lift to where it lifted, over the time to the lift, so that a finger
 * that slows or stops before it lifts is less fast.
 */
function flungWay(finger: Finger, liftedAt: number): -1 | 0 | 1 {
  const first = finger.moves.find(({ at }) => at >= liftedAt - FLING_WINDOW_MS);
  const last = finger.moves.at(-1);
  if (!first || !last) return 0;
  const speed = (last.x - first.x) / (liftedAt - first.at);
  if (Math.abs(speed) <= FLING_PX_PER_MS) return 0;
  return speed < 0 ? -1 : 1;
}

/** A finger on the element until it lifts: where it was put down, and its slide once it has one. */
interface Finger {
  readonly x: number;
  readonly y: number;
  by: number;
  sliding: boolean;
  readonly moves: { readonly x: number; readonly at: number }[];
}
